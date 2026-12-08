import { Plan } from '@sandworm/postgresql-typeorm';
import type { DATA_SOURCE_QUERY_ENGINE, DataSourceId } from '@sandworm/types';

export type QueryEngine = (typeof DATA_SOURCE_QUERY_ENGINE)[DataSourceId];

export type ComputeConfig = {
  // Credits (US dollars) a workspace gets each month on each plan; null is no limit. Pro is for a personal workspace;
  // a team workspace on Pro gets proTeamCredits.
  creditsByPlan: Record<Plan, number | null>;
  // Credits every workspace gets each month for Python and DuckDB only, before it spends paid credits on them
  baseCredits: number;
  proTeamCredits: number;
  // Workspaces with no limit whatever their plan (our own, partners)
  unlimitedWorkspaceIds: string[];
  // What a minute of Python costs, billed by the second, and what one query on each engine costs
  pythonPerMinuteUsd: number;
  queryUsd: Record<QueryEngine, number>;
  // Paying in USDC on Base with Base Pay: off until a treasury address is set
  payment: {
    treasuryAddress: string | null;
    // What Pro costs for a personal (individual) and a team workspace
    individualMonthUsd: number;
    individualYearUsd: number;
    teamMonthUsd: number;
    teamYearUsd: number;
  };
};
