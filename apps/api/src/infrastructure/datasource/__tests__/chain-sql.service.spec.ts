jest.mock('../dune/dune-datasource.service', () => ({ DuneDataSourceService: jest.fn() }));

import { ChainSqlService } from '../chain-sql.service';

const service = (dune: boolean, sandwormCloud: boolean, paid = true, duneAllowed = paid) =>
  new ChainSqlService(
    { canRunSql: async () => dune } as any,
    { canRunSql: async () => sandwormCloud } as any,
    { isPaid: async () => paid, canUseDune: async () => duneAllowed } as any,
  );

describe('ChainSqlService', () => {
  it('is available when either Dune or Sandworm Cloud can run SQL', async () => {
    expect(await service(true, false).status('w1')).toEqual({ available: true, paidPlanRequired: false, sources: { dune: true, sandworm_cloud: false } });
    expect((await service(false, true).status('w1')).available).toBe(true);
  });

  it('is unavailable only when both are down', async () => {
    expect(await service(false, false).status('w1')).toEqual({ available: false, paidPlanRequired: false, sources: { dune: false, sandworm_cloud: false } });
  });

  it('leaves a workspace on the free plan with Sandworm Cloud only', async () => {
    expect(await service(true, true, false, false).status('w1')).toEqual({ available: true, paidPlanRequired: false, sources: { dune: false, sandworm_cloud: true } });
  });

  it('leaves a trial workspace with Sandworm Cloud only, even if Dune is up', async () => {
    expect(await service(true, true, true, false).status('w1')).toEqual({ available: true, paidPlanRequired: false, sources: { dune: false, sandworm_cloud: true } });
    expect((await service(true, false, true, false).status('w1')).available).toBe(false);
  });
});
