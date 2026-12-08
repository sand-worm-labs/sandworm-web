import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RunQueryResult, SuccessRunQueryResult } from '@sandworm/types';
import { AllConfigType } from '@/core/config/config.type';
import { PythonExecutorService } from '../../python-executor.service';
import { PythonQueryRunnerService } from '../python/python-query-runner.service';

// Runs SQL blocks on Snowflake's SQL API (Dune's datashare), the way
// CdpQueryService does for Coinbase: the kernel posts the query and the rows
// land in a dataframe. The API takes a key-pair JWT, signed here so the
// private key never enters the kernel.
@Injectable()
export class SnowflakeQueryService {
  constructor(
    private readonly pythonExecutor: PythonExecutorService,
    private readonly queryRunner: PythonQueryRunnerService,
    private readonly configService: ConfigService<AllConfigType>,
  ) { }

  private get config() {
    return this.configService.getOrThrow('snowflake', { infer: true });
  }

  get isConfigured(): boolean {
    const { account, user, privateKey, warehouse } = this.config;
    return !!(account && user && privateKey && warehouse);
  }

  // A key-pair JWT valid ten minutes, long enough to poll a slow query and
  // fetch its pages. Issuer is ACCOUNT.USER.SHA256:<public key fingerprint>.
  token(): string {
    if (!this.isConfigured) throw new ForbiddenException('SNOWFLAKE_ACCOUNT/USER/PRIVATE_KEY/WAREHOUSE are not set');
    const { account, user, privateKey } = this.config;
    const key = createPrivateKey(privateKey);
    const fingerprint = createHash('sha256').update(createPublicKey(key).export({ type: 'spki', format: 'der' })).digest('base64');
    const subject = `${account.split('.')[0]}.${user}`.toUpperCase();
    const now = Math.floor(Date.now() / 1000);
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iss: `${subject}.SHA256:${fingerprint}`, sub: subject, iat: now, exp: now + 600 })}`;
    return `${unsigned}.${sign('sha256', Buffer.from(unsigned), key).toString('base64url')}`;
  }

  url(): string {
    return `https://${this.config.account.toLowerCase()}.snowflakecomputing.com`;
  }

  async execute(
    workspaceId: string,
    sessionId: string,
    queryId: string,
    dataframeName: string,
    sql: string,
    resultOptions: { pageSize: number; dashboardPageSize: number },
    onProgress: (result: SuccessRunQueryResult) => void,
  ): Promise<[Promise<RunQueryResult>, () => Promise<void>]> {
    const rendered = await this.pythonExecutor.renderJinja({ workspaceId, sessionId }, sql);

    if (typeof rendered !== 'string') {
      return [Promise.resolve({ ...rendered, type: 'python-error' }), async () => { }];
    }

    return this.queryRunner.runQuery(
      workspaceId,
      sessionId,
      this.buildQueryCode(queryId, rendered, resultOptions, this.token()),
      this.queryRunner.buildLoadDataframeCode(queryId, dataframeName),
      `/home/sandwormuser/.sandworm/query-${queryId}.flag`,
      onProgress,
    );
  }

  buildQueryCode(
    queryId: string,
    sql: string,
    resultOptions: { pageSize: number; dashboardPageSize: number },
    token: string,
  ): string {
    const { warehouse, database, schema, role } = this.config;
    // Unset context fields are left out, so the user's defaults apply.
    const body = Object.fromEntries(
      Object.entries({ statement: sql, timeout: 300, warehouse, database, schema, role }).filter(([, v]) => v),
    );
    return `
def _sandworm_make_snowflake_query():
    import json, time, pandas as pd, os, urllib.request, urllib.error

    base = "/home/sandwormuser/.sandworm/query-${queryId}"
    os.makedirs("/home/sandwormuser/.sandworm", exist_ok=True)

    page_size = ${resultOptions.pageSize}
    dashboard_page_size = ${resultOptions.dashboardPageSize}
    host = ${JSON.stringify(this.url())}
    headers = {
        "Authorization": "Bearer " + ${JSON.stringify(token)},
        "X-Snowflake-Authorization-Token-Type": "KEYPAIR_JWT",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }

    def call(path, data=None):
        request = urllib.request.Request(host + path, data=data, headers=headers, method="POST" if data else "GET")
        try:
            with urllib.request.urlopen(request, timeout=330) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as e:
            # Errors come as {"code", "message"}; fall back to the raw body.
            raw = e.read().decode(errors="replace")
            try:
                error = json.loads(raw)
                raise Exception(f"{error['code']}: {error['message']}")
            except (ValueError, KeyError, TypeError):
                raise Exception(f"HTTP {e.code}: {raw[:500]}")

    try:
        status, body = call("/api/v2/statements", json.dumps(${JSON.stringify(body)}).encode())
        # 202: still running past 45s; poll until it is done.
        while status == 202:
            time.sleep(2)
            status, body = call(body["statementStatusUrl"])

        meta = body["resultSetMetaData"]
        data = body.get("data") or []
        for i in range(1, len(meta.get("partitionInfo") or [])):
            data += call(f"{body['statementStatusUrl']}?partition={i}")[1].get("data") or []

        # Every value comes as a string; dates as days and timestamps as seconds since 1970.
        df = pd.DataFrame(data, columns=[c["name"] for c in meta["rowType"]])
        for c in meta["rowType"]:
            col, kind = c["name"], c["type"]
            if kind in ("fixed", "real"):
                df[col] = pd.to_numeric(df[col])
            elif kind == "boolean":
                df[col] = df[col].map({"true": True, "false": False})
            elif kind == "date":
                df[col] = pd.to_datetime(pd.to_numeric(df[col]), unit="D")
            elif kind.startswith("timestamp"):
                df[col] = pd.to_datetime(pd.to_numeric(df[col].str.split(" ").str[0]), unit="s")

        rows = json.loads(df.head(max(page_size, dashboard_page_size)).to_json(orient="records", date_format="iso"))
        for r in rows:
            for k in r:
                r[k] = str(r[k])

        result = {
            "version": 3,
            "type": "success",
            "columns": [{"name": c, "type": t.name} for c, t in df.dtypes.items()],
            "rows": rows[:page_size],
            "count": len(df),
            "page": 0,
            "pageSize": page_size,
            "pageCount": int(len(df) / page_size + 1) if page_size > 0 else 1,
            "dashboardPage": 0,
            "dashboardPageSize": dashboard_page_size,
            "dashboardPageCount": int(len(df) / dashboard_page_size + 1) if dashboard_page_size > 0 else 1,
            "dashboardRows": rows[:dashboard_page_size],
        }

        print(json.dumps(result, default=str))
        df.to_parquet(base + ".parquet.gzip", compression="gzip", index=False)
        df.to_csv(base + ".csv", index=False)

    except Exception as e:
        print(json.dumps({"type": "syntax-error", "message": f"[Snowflake] {e}"}))

_sandworm_make_snowflake_query()
`;
  }
}
