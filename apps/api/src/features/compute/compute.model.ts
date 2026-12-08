import { Field, Float, ObjectType } from '@nestjs/graphql';

// What each action costs, in US dollars, as set in the env
@ObjectType()
export class RunPrices {
  @Field(() => Float, { description: 'A minute of Python, billed by the second' })
  pythonPerMinuteUsd!: number;

  @Field(() => Float) duckdbQueryUsd!: number;
  @Field(() => Float) sandwormCloudQueryUsd!: number;
  @Field(() => Float) coinbaseQueryUsd!: number;
  @Field(() => Float) snowflakeQueryUsd!: number;
  @Field(() => Float) duneQueryUsd!: number;
}

// A workspace's credits this month: base credits for Python and DuckDB, paid credits for everything
@ObjectType()
export class ComputeBalance {
  @Field(() => Float, { nullable: true, description: 'Base credits a month, for Python and DuckDB only; null is no limit' })
  baseUsd!: number | null;

  @Field(() => Float, { description: 'Base credits spent this month' })
  baseSpentUsd!: number;

  @Field(() => Float, { nullable: true, description: 'Paid credits (US dollars) this month, for everything; null is no limit' })
  allowanceUsd!: number | null;

  @Field(() => Float, { description: 'Paid credits spent this month, on runs and AI' })
  spentUsd!: number;

  @Field(() => Float, { description: 'Paid credits spent on notebook runs' })
  computeUsd!: number;

  @Field(() => Float, { description: 'Spent on AI' })
  aiUsd!: number;

  @Field({ description: 'When the month, and so the credits, start again' })
  resetsAt!: Date;

  @Field(() => RunPrices)
  prices!: RunPrices;
}
