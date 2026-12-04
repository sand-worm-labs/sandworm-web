import { Column, Entity, PrimaryColumn } from 'typeorm';

// Credits (US dollars) a workspace spent on notebook runs in a month, counted against its monthly credits.
// A new month starts a new row, so the allowance renews by itself.
@Entity('compute_usage')
export class ComputeUsageEntity {
  @PrimaryColumn({ name: 'workspace_id', type: 'uuid' })
  workspaceId!: string;

  // The first day of the month
  @PrimaryColumn({ type: 'date' })
  month!: string;

  // numeric comes back from Postgres as a string
  @Column({ name: 'spent_usd', type: 'numeric', precision: 14, scale: 6, default: 0 })
  spentUsd!: string;

  // Base credits (Python and DuckDB only) spent this month; spent_usd is what came out of paid credits
  @Column({ name: 'base_spent_usd', type: 'numeric', precision: 14, scale: 6, default: 0 })
  baseSpentUsd!: string;

  // Credits bought for this month on top of the plan's
  @Column({ name: 'topped_up_usd', type: 'numeric', precision: 12, scale: 2, default: 0 })
  toppedUpUsd!: string;
}
