import { registerAs } from '@nestjs/config';

export type CoinGeckoConfig = {
  apiKey?: string;
  // Upstream calls a minute for everyone together, under the plan's own limit
  maxPerMinute: number;
  // Where a cloud kernel reaches this API's CoinGecko route
  gatewayUrl: string;
};

export default registerAs<CoinGeckoConfig>('coingecko', () => ({
  apiKey: process.env.COINGECKO_API_KEY,
  maxPerMinute: parseInt(process.env.COINGECKO_MAX_PER_MINUTE || '400', 10),
  gatewayUrl:
    process.env.COINGECKO_GATEWAY_URL || `${process.env.BACKEND_DOMAIN ?? 'http://localhost:3001'}/api/v1/coingecko`,
}));
