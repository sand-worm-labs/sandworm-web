import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ComputeUsageEntity, Plan, WorkspaceEntity } from '@sandworm/postgresql-typeorm';
import type { AllConfigType } from '@/core/config/config.type';
import { OpenRouterService } from '@/infrastructure/openrouter/openrouter.service';
import { ComputeBalance } from './compute.model';
import type { QueryEngine } from './config/compute-config.type';

export const OUT_OF_COMPUTE_ERROR = 'OutOfCredits';

// The first day of this month (UTC), which names its row
const thisMonth = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
};

// Two monthly balances, in US dollars. Base credits, the same for every workspace, pay for Python and DuckDB only. Paid
// credits (its plan's or an amount set by hand, plus what it bought) pay for everything: Sandworm Cloud, Coinbase, Dune,
// AI, and Python and DuckDB once the base is spent. Each cell costs its seconds of Python, or one query on its engine, at
// the prices in the env. AI spend is what the workspace's OpenRouter key used this month, and that key's limit is kept at
// what paid compute left, so AI stops once the paid credits are spent.
@Injectable()
export class ComputeService {
  private readonly logger = new Logger(ComputeService.name);
  // AI spend is read from OpenRouter, so a balance checked before every cell reuses it for a minute; the key's limit is
  // synced as often
  private readonly ai = new Map<string, { usd: number; at: number }>();

  constructor(
    @InjectRepository(WorkspaceEntity)
    private readonly workspaces: Repository<WorkspaceEntity>,
    @InjectRepository(ComputeUsageEntity)
    private readonly usage: Repository<ComputeUsageEntity>,
    private readonly config: ConfigService<AllConfigType>,
    private readonly openRouter: OpenRouterService,
  ) {}

  async balance(workspaceId: string): Promise<ComputeBalance> {
    const month = thisMonth();
    const [workspace, used] = await Promise.all([
      this.workspaces.findOne({ where: { id: workspaceId }, select: { id: true, plan: true, isPersonal: true, monthlyCreditsUsd: true } }),
      this.usage.findOneBy({ workspaceId, month: month.toISOString().slice(0, 10) }),
    ]);
    const { creditsByPlan, baseCredits, proTeamCredits, unlimitedWorkspaceIds } = this.config.getOrThrow('compute', { infer: true });
    const unlimited = unlimitedWorkspaceIds.includes(workspaceId);
    const plan = workspace?.plan ?? Plan.FREE;
    const planCredits =
      workspace?.monthlyCreditsUsd != null
        ? Number(workspace.monthlyCreditsUsd)
        : plan === Plan.PRO && !workspace?.isPersonal
          ? proTeamCredits
          : creditsByPlan[plan];
    // Credits bought this month come on top of the plan's
    const allowanceUsd = unlimited || planCredits === null ? null : planCredits + Number(used?.toppedUpUsd ?? 0);
    const computeUsd = Number(used?.spentUsd ?? 0);
    const aiUsd = await this.aiSpend(workspaceId, allowanceUsd, computeUsd);
    const { pythonPerMinuteUsd, queryUsd } = this.config.getOrThrow('compute', { infer: true });
    return {
      baseUsd: unlimited ? null : baseCredits,
      baseSpentUsd: Number(used?.baseSpentUsd ?? 0),
      allowanceUsd,
      spentUsd: computeUsd + aiUsd,
      computeUsd,
      aiUsd,
      resetsAt: new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1)),
      prices: {
        pythonPerMinuteUsd,
        duckdbQueryUsd: queryUsd.duckdb,
        sandwormCloudQueryUsd: queryUsd.postgres,
        coinbaseQueryUsd: queryUsd.cdp,
        snowflakeQueryUsd: queryUsd.snowflake,
        duneQueryUsd: queryUsd.trino,
      },
    };
  }

  // The key's AI spend this month, read at most once a minute. Each read also sets the key's limit to what compute left,
  // so AI never spends past the credits; OpenRouter being down costs no run, it just counts as no AI spend.
  private async aiSpend(workspaceId: string, allowanceUsd: number | null, computeUsd: number): Promise<number> {
    const cached = this.ai.get(workspaceId);
    if (cached && Date.now() - cached.at < 60_000) return cached.usd;
    try {
      const [usd] = await Promise.all([
        this.openRouter.workspaceAiSpend(workspaceId),
        this.openRouter.setWorkspaceAiLimit(workspaceId, allowanceUsd === null ? null : Math.max(0, allowanceUsd - computeUsd)),
      ]);
      this.ai.set(workspaceId, { usd, at: Date.now() });
      return usd;
    } catch (err) {
      this.logger.warn({ workspaceId, err }, 'Could not read AI spend from OpenRouter');
      return cached?.usd ?? 0;
    }
  }

  // Forget the cached AI spend, so the next balance syncs the AI key's limit (after a payment changed the credits)
  forget(workspaceId: string): void {
    this.ai.delete(workspaceId);
  }

  async topUp(workspaceId: string, usd: number): Promise<void> {
    const month = thisMonth().toISOString().slice(0, 10);
    await this.usage.createQueryBuilder().insert().values({ workspaceId, month, spentUsd: '0' }).orIgnore().execute();
    await this.usage.increment({ workspaceId, month }, 'toppedUpUsd', usd);
    this.forget(workspaceId);
  }

  // Whether a cell may run: Python and DuckDB (onBase) on base credits or paid ones, anything else on paid ones only
  canRun({ baseUsd, baseSpentUsd, allowanceUsd, spentUsd }: ComputeBalance, onBase: boolean): boolean {
    const paidLeft = allowanceUsd === null || spentUsd < allowanceUsd;
    return paidLeft || (onBase && (baseUsd === null || baseSpentUsd < baseUsd));
  }

  // A query costs its engine's price whatever it took; any other cell its seconds of Python
  costOf(engine: QueryEngine | null, seconds: number): number {
    const { pythonPerMinuteUsd, queryUsd } = this.config.getOrThrow('compute', { infer: true });
    return engine ? queryUsd[engine] : (seconds / 60) * pythonPerMinuteUsd;
  }

  // Python and DuckDB (onBase) come out of base credits while there are any, the rest out of paid credits
  async spend(workspaceId: string, usd: number, onBase: boolean): Promise<void> {
    const month = thisMonth().toISOString().slice(0, 10);
    // The month's row first, if it isn't there yet; then increments, so runs ending at once all count
    await this.usage.createQueryBuilder().insert().values({ workspaceId, month, spentUsd: '0' }).orIgnore().execute();
    let fromBase = 0;
    if (onBase) {
      const { baseCredits } = this.config.getOrThrow('compute', { infer: true });
      const row = await this.usage.findOneByOrFail({ workspaceId, month });
      fromBase = Math.min(usd, Math.max(0, baseCredits - Number(row.baseSpentUsd)));
      if (fromBase > 0) await this.usage.increment({ workspaceId, month }, 'baseSpentUsd', fromBase);
    }
    if (usd > fromBase) await this.usage.increment({ workspaceId, month }, 'spentUsd', usd - fromBase);
  }
}
