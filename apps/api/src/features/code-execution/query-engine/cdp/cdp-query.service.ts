import { createPrivateKey, randomBytes, sign } from 'node:crypto';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RunQueryResult, SuccessRunQueryResult } from '@sandworm/types';
import { AllConfigType } from '@/core/config/config.type';
import { PythonExecutorService } from '../../python-executor.service';
import { PythonQueryRunnerService } from '../python/python-query-runner.service';

const CDP_HOST = 'api.cdp.coinbase.com';
const CDP_QUERY_PATH = '/platform/v2/data/query/run';

// Runs SQL blocks on Coinbase's CDP SQL API (ClickHouse dialect over indexed
// Base data), the way TrinoQueryService does for Dune: the kernel posts the
// query and the rows land in a dataframe. The API takes a short-lived JWT
// signed with the CDP API key, made here so the secret never enters the kernel.
@Injectable()
export class CdpQueryService {
  constructor(
    private readonly pythonExecutor: PythonExecutorService,
    private readonly queryRunner: PythonQueryRunnerService,
    private readonly configService: ConfigService<AllConfigType>,
  ) { }

  get isConfigured(): boolean {
    const { apiKeyId, apiKeySecret } = this.configService.getOrThrow('cdp', { infer: true });
    return !!(apiKeyId && apiKeySecret);
  }

  // A CDP bearer token for one request, valid two minutes. Ed25519 keys (the
  // default) are a base64 seed+public key; older ECDSA keys are an ES256 PEM.
  token(method: 'GET' | 'POST', path: string): string {
    if (!this.isConfigured) throw new ForbiddenException('CDP_API_KEY_ID/CDP_API_KEY_SECRET are not set');
    const { apiKeyId, apiKeySecret } = this.configService.getOrThrow('cdp', { infer: true });
    const ec = apiKeySecret.includes('BEGIN');
    const now = Math.floor(Date.now() / 1000);
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const unsigned = `${part({ alg: ec ? 'ES256' : 'EdDSA', kid: apiKeyId, typ: 'JWT', nonce: randomBytes(16).toString('hex') })}.${part({
      sub: apiKeyId,
      iss: 'cdp',
      nbf: now,
      iat: now,
      exp: now + 120,
      uris: [`${method} ${CDP_HOST}${path}`],
    })}`;

    let signature: Buffer;
    if (ec) {
      signature = sign('sha256', Buffer.from(unsigned), { key: apiKeySecret, dsaEncoding: 'ieee-p1363' });
    } else {
      const raw = Buffer.from(apiKeySecret, 'base64');
      const key = createPrivateKey({
        key: { kty: 'OKP', crv: 'Ed25519', d: raw.subarray(0, 32).toString('base64url'), x: raw.subarray(32).toString('base64url') },
        format: 'jwk',
      });
      signature = sign(null, Buffer.from(unsigned), key);
    }
    return `${unsigned}.${signature.toString('base64url')}`;
  }

  url(path: string): string {
    return `https://${CDP_HOST}${path}`;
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
      this.buildQueryCode(queryId, rendered, resultOptions, this.token('POST', CDP_QUERY_PATH)),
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
    return `
def _sandworm_make_cdp_query():
    import json, pandas as pd, os, urllib.request, urllib.error

    base = "/home/sandwormuser/.sandworm/query-${queryId}"
    os.makedirs("/home/sandwormuser/.sandworm", exist_ok=True)

    page_size = ${resultOptions.pageSize}
    dashboard_page_size = ${resultOptions.dashboardPageSize}

    request = urllib.request.Request(
        ${JSON.stringify(this.url(CDP_QUERY_PATH))},
        data=json.dumps({"sql": ${JSON.stringify(sql)}}).encode(),
        headers={"Authorization": "Bearer " + ${JSON.stringify(token)}, "Content-Type": "application/json"},
        method="POST",
    )
    try:
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                body = json.load(response)
        except urllib.error.HTTPError as e:
            # Errors come as {"errorType", "errorMessage"}; fall back to the raw body.
            raw = e.read().decode(errors="replace")
            try:
                error = json.loads(raw)
                raise Exception(f"{error['errorType']}: {error['errorMessage']}")
            except (ValueError, KeyError, TypeError):
                raise Exception(f"HTTP {e.code}: {raw[:500]}")

        # schema.columns keeps the SELECT's column order, even with no rows.
        columns = [c["name"] for c in (body.get("schema") or {}).get("columns") or []]
        df = pd.DataFrame(body.get("result") or [], columns=columns or None)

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
        print(json.dumps({"type": "syntax-error", "message": f"[Coinbase] {e}"}))

_sandworm_make_cdp_query()
`;
  }
}
