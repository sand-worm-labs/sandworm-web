import { AppConfig } from '@sandworm/graphql';
import { DatabaseConfig } from '@sandworm/postgresql-typeorm';
import { JupyterConfig } from '@sandworm/jupyter';
import { AuthConfig } from '@/features/auth/core/config/auth-config.type';
import { DynamicConfig } from '@/features/auth/dynamic/config/dynamic-config.type';
import { TelegramConfig } from '@/features/auth/telegram/config/telegram-config.type';
import { GoogleConfig } from '@/features/auth/google/config/google-config.type';
import { MailConfig } from '@/infrastructure/mail/config/mail-config.type';
import { GithubConfig } from "@/features/auth/github/config/github-config.type";
import { BlockExecutorConfig } from '@/features/block-executor/config/block-executor-config.type';
import { OpenRouterConfig } from "@/infrastructure/openrouter/config/openrouter-config.type";
import { AiServiceConfig } from '@/infrastructure/ai/config/ai-service-config.type';
import { RedisConfig } from '@/infrastructure/redis/redis.config';
import { TrinoConfig } from '@/infrastructure/datasource/dune/config/trino-config.type';
import { CdpConfig } from '@/infrastructure/datasource/coinbase/config/cdp-config.type';
import { EtherscanConfig } from '@/infrastructure/datasource/etherscan/config/etherscan-config.type';
import { McpOauthConfig } from '@/features/mcp-oauth/config/mcp-oauth-config.type';
import { OauthConfig } from '@/features/oauth/config/oauth-config.type';
import { CoinGeckoConfig } from '@/features/coingecko/coingecko.config';
import { ComputeConfig } from '@/features/compute/config/compute-config.type';

export type AllConfigType = {
  app: AppConfig;
  ai:AiServiceConfig;
  database: DatabaseConfig;
  auth: AuthConfig;
  jupyter: JupyterConfig;
  redis:RedisConfig;
  google: GoogleConfig;
  dynamic: DynamicConfig;
  telegram: TelegramConfig;
  mail: MailConfig;
  github: GithubConfig,
  blockExecutor: BlockExecutorConfig
  openrouter: OpenRouterConfig
  trino: TrinoConfig
  cdp: CdpConfig
  etherscan: EtherscanConfig
  mcpOauth: McpOauthConfig
  oauth: OauthConfig
  compute: ComputeConfig
  coingecko: CoinGeckoConfig
};