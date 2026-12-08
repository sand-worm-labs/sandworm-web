import { registerAs } from '@nestjs/config';
import { IsNumberString, IsOptional, IsString } from 'class-validator';
import { Plan } from '@sandworm/postgresql-typeorm';
import validateConfig from '@/common/utils/validate-config';
import { ComputeConfig } from './compute-config.type';

class EnvironmentVariablesValidator {
  @IsNumberString() @IsOptional() CREDITS_BASE: string;
  @IsNumberString() @IsOptional() CREDITS_FREE: string;
  @IsNumberString() @IsOptional() CREDITS_TRIAL: string;
  @IsNumberString() @IsOptional() CREDITS_PROFESSIONAL: string;
  @IsNumberString() @IsOptional() CREDITS_PROFESSIONAL_TEAM: string;
  @IsNumberString() @IsOptional() CREDITS_ENTERPRISE: string;
  @IsString() @IsOptional() CREDITS_UNLIMITED_WORKSPACE_IDS: string;
  @IsNumberString() @IsOptional() PRICE_PYTHON_PER_MINUTE: string;
  @IsNumberString() @IsOptional() PRICE_QUERY_DUCKDB: string;
  @IsNumberString() @IsOptional() PRICE_QUERY_SANDWORM_CLOUD: string;
  @IsNumberString() @IsOptional() PRICE_QUERY_COINBASE: string;
  @IsNumberString() @IsOptional() PRICE_QUERY_SNOWFLAKE: string;
  @IsNumberString() @IsOptional() PRICE_QUERY_DUNE: string;
  @IsString() @IsOptional() PAYMENT_TREASURY_ADDRESS: string;
  @IsNumberString() @IsOptional() PRICE_INDIVIDUAL_MONTH: string;
  @IsNumberString() @IsOptional() PRICE_INDIVIDUAL_YEAR: string;
  @IsNumberString() @IsOptional() PRICE_TEAM_MONTH: string;
  @IsNumberString() @IsOptional() PRICE_TEAM_YEAR: string;
}

// An unset variable keeps its default
function usd(name: string, fallback: number): number;
function usd(name: string, fallback: null): number | null;
function usd(name: string, fallback: number | null) {
  const value = process.env[name];
  return value ? parseFloat(value) : fallback;
}

export default registerAs<ComputeConfig>('compute', () => {
  validateConfig(process.env, EnvironmentVariablesValidator);

  return {
    creditsByPlan: {
      [Plan.FREE]: usd('CREDITS_FREE', 0),
      [Plan.TRIAL]: usd('CREDITS_TRIAL', 0),
      [Plan.PRO]: usd('CREDITS_PROFESSIONAL', 50),
      [Plan.ENTERPRISE]: usd('CREDITS_ENTERPRISE', null),
    },
    unlimitedWorkspaceIds: (process.env.CREDITS_UNLIMITED_WORKSPACE_IDS ?? '')
      .split(',')
      .map(id => id.trim())
      .filter(Boolean),
    baseCredits: usd('CREDITS_BASE', 20),
    proTeamCredits: usd('CREDITS_PROFESSIONAL_TEAM', 300),
    pythonPerMinuteUsd: usd('PRICE_PYTHON_PER_MINUTE', 0.02),
    queryUsd: {
      duckdb: usd('PRICE_QUERY_DUCKDB', 0.01),
      postgres: usd('PRICE_QUERY_SANDWORM_CLOUD', 0.2),
      cdp: usd('PRICE_QUERY_COINBASE', 0.5),
      snowflake: usd('PRICE_QUERY_SNOWFLAKE', 0.05),
      trino: usd('PRICE_QUERY_DUNE', 1),
    },
    // USDC on Base
    payment: {
      treasuryAddress: process.env.PAYMENT_TREASURY_ADDRESS || null,
      individualMonthUsd: usd('PRICE_INDIVIDUAL_MONTH', 50),
      individualYearUsd: usd('PRICE_INDIVIDUAL_YEAR', usd('PRICE_INDIVIDUAL_MONTH', 50) * 12),
      teamMonthUsd: usd('PRICE_TEAM_MONTH', 300),
      teamYearUsd: usd('PRICE_TEAM_YEAR', usd('PRICE_TEAM_MONTH', 300) * 12),
    },
  };
});
