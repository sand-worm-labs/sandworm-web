import { ComputeService } from '../compute.service';

jest.mock('@/infrastructure/openrouter/openrouter.service', () => ({ OpenRouterService: class {} }));

const balance = (baseSpentUsd: number, spentUsd: number, allowanceUsd: number | null = 0) =>
  ({ baseUsd: 20, baseSpentUsd, allowanceUsd, spentUsd }) as any;

function makeService(baseSpentUsd = 0) {
  const usage = {
    createQueryBuilder: () => ({ insert: () => ({ values: () => ({ orIgnore: () => ({ execute: jest.fn() }) }) }) }),
    findOneByOrFail: jest.fn().mockResolvedValue({ baseSpentUsd: String(baseSpentUsd) }),
    increment: jest.fn(),
  };
  const config = { getOrThrow: () => ({ baseCredits: 20 }) };
  const service = new ComputeService({} as any, usage as any, config as any, {} as any);
  return { service, usage };
}

describe('ComputeService', () => {
  it('runs Python and DuckDB on base credits, anything else only on paid ones', () => {
    const { service } = makeService();
    expect(service.canRun(balance(5, 0), true)).toBe(true);
    expect(service.canRun(balance(5, 0), false)).toBe(false);
    expect(service.canRun(balance(20, 0), true)).toBe(false);
    expect(service.canRun(balance(20, 10, 50), true)).toBe(true);
    expect(service.canRun(balance(20, 10, 50), false)).toBe(true);
    expect(service.canRun(balance(20, 10, null), false)).toBe(true);
  });

  it('spends Python and DuckDB from the base first, the rest from paid credits', async () => {
    const { service, usage } = makeService(19);
    await service.spend('w1', 3, true);
    expect(usage.increment).toHaveBeenCalledWith(expect.anything(), 'baseSpentUsd', 1);
    expect(usage.increment).toHaveBeenCalledWith(expect.anything(), 'spentUsd', 2);
  });

  it('spends other queries from paid credits only', async () => {
    const { service, usage } = makeService(0);
    await service.spend('w1', 1, false);
    expect(usage.increment).toHaveBeenCalledTimes(1);
    expect(usage.increment).toHaveBeenCalledWith(expect.anything(), 'spentUsd', 1);
  });
});
