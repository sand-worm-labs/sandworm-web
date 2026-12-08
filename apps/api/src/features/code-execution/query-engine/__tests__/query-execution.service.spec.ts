jest.mock('../duckdb/duckdb-query.service', () => ({ DuckDBQueryService: jest.fn() }));
jest.mock('../trino/trino-query.service', () => ({ TrinoQueryService: jest.fn() }));
jest.mock('../postgres/postgres-query.service', () => ({ PostgresQueryService: jest.fn() }));
jest.mock('../cdp/cdp-query.service', () => ({ CdpQueryService: jest.fn() }));
jest.mock('../snowflake/snowflake-query.service', () => ({ SnowflakeQueryService: jest.fn() }));

import { QueryExecutionService } from '../query-execution.service';

const RAN = [Promise.resolve({ type: 'success' }), async () => {}];

function makeService(paid: boolean, duneAllowed = paid) {
  const engine = () => ({ execute: jest.fn().mockResolvedValue(RAN) });
  const duckdb = engine();
  const trino = engine();
  const postgres = engine();
  const cdp = engine();
  const snowflake = engine();
  const service = new QueryExecutionService(duckdb as any, trino as any, postgres as any, cdp as any, snowflake as any, { isPaid: async () => paid, canUseDune: async () => duneAllowed } as any);
  const run = (datasource: 'duckdb' | 'trino' | 'postgres' | 'cdp') =>
    service.makeSQLQuery('w1', 's1', 'q1', 'df', datasource, 'select 1', { pageSize: 50, dashboardPageSize: 0 }, () => {}, null);
  return { run, duckdb, trino, postgres, cdp };
}

describe('QueryExecutionService', () => {
  it('fails only Dune queries on the free plan, and runs Sandworm Cloud', async () => {
    const { run, trino, postgres } = makeService(false);

    const [dune] = await run('trino');
    expect(await dune).toMatchObject({ type: 'python-error', ename: 'PaidPlanRequired' });
    expect((await dune as any).evalue).toContain('Dune needs the Pro plan');
    expect(trino.execute).not.toHaveBeenCalled();

    await run('postgres');
    expect(postgres.execute).toHaveBeenCalled();
  });

  it('blocks Dune but runs Sandworm Cloud on the trial plan', async () => {
    const { run, trino, postgres } = makeService(true, false);

    const [dune] = await run('trino');
    expect(await dune).toMatchObject({ type: 'python-error', ename: 'PaidPlanRequired' });
    expect((await dune as any).evalue).toContain('Dune needs the Pro plan');
    expect(trino.execute).not.toHaveBeenCalled();

    await run('postgres');
    expect(postgres.execute).toHaveBeenCalled();
  });

  it('still runs DuckDB on the free plan', async () => {
    const { run, duckdb } = makeService(false);
    await run('duckdb');
    expect(duckdb.execute).toHaveBeenCalled();
  });

  it('runs Dune and Sandworm Cloud on a paid plan', async () => {
    const { run, trino, postgres } = makeService(true);
    await run('trino');
    await run('postgres');
    expect(trino.execute).toHaveBeenCalled();
    expect(postgres.execute).toHaveBeenCalled();
  });
});
