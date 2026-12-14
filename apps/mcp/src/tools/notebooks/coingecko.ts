import { tokens } from './tool-catalog.ts';

// CoinGecko's Analyst plan, arranged by the question a trader asks. The API holds the key and serves these through
// `await coingecko(path, ...)` in any python cell, so none of it needs a key or spends query credits.

export type CoinGeckoSource = {
  id: string;
  answers: string;
  // Words a sub-goal is matched on, besides `answers`.
  keywords: string[];
  calls: { call: string; gives: string }[];
  notes?: string;
};

export const COINGECKO_SOURCES: CoinGeckoSource[] = [
  {
    id: 'token_safety',
    answers: 'Is this token safe to touch: honeypot, mint and freeze authority, who holds it, is liquidity leaving',
    keywords: ['safe', 'safety', 'rug', 'scam', 'honeypot', 'mint', 'freeze', 'authority', 'risk', 'audit', 'concentration', 'liquidity', 'pull'],
    calls: [
      { call: 'onchain/networks/{network}/tokens/{token}/info', gives: 'gt_score, is_honeypot, mint_authority, freeze_authority, holders {count, distribution_percentage}, socials' },
      { call: 'onchain/networks/{network}/tokens/{token}/top_holders', gives: 'rank, address, label, percentage, value; add include_pnl_details=True for average buy price and profit' },
      { call: 'onchain/networks/{network}/pools/{pool}/liquidity_events', gives: 'every add and remove of liquidity: kind, volume_in_usd, tx_from_address, time (kind="remove" for pulls)' },
    ],
  },
  {
    id: 'smart_money',
    answers: 'Who is making money on this token, are they still holding, and is the holder base growing',
    keywords: ['smart', 'money', 'trader', 'whale', 'profit', 'pnl', 'winner', 'holder', 'accumulate', 'accumulating', 'distribution', 'insider', 'sniper', 'copytrade'],
    calls: [
      { call: 'onchain/networks/{network}/tokens/{token}/top_traders', gives: 'traders (up to 50): address, name, label, realized_pnl_usd, unrealized_pnl_usd, token_balance, average buy and sell price, buy and sell totals; sort="realized_pnl_usd_desc", include_address_label=True' },
      { call: 'onchain/networks/{network}/tokens/{token}/top_holders', gives: 'who holds most, with include_pnl_details=True whether they are in profit' },
      { call: 'onchain/networks/{network}/tokens/{token}/holders_chart', gives: 'holder count over time: token_holders_list of [time, count]; days="7"|"30"|"max"' },
    ],
    notes: 'top_traders covers tokens created after 1 September 2023, not stablecoins or wrapped natives.',
  },
  {
    id: 'wallet',
    answers: 'What does this wallet hold, how much has it made, and what is it trading now',
    keywords: ['wallet', 'address', 'portfolio', 'balance', 'holding', 'pnl', 'profit', 'follow', 'track', 'copytrade', 'transfer'],
    calls: [
      { call: 'onchain/wallets/{address}/pnl', gives: 'total realized and unrealized pnl and token_stats per token; networks="solana" is required' },
      { call: 'onchain/wallets/{address}/balances', gives: 'every holding with price_usd, value_usd, 24h change and the liquidity behind it; networks="solana" is required, value_usd_min drops dust' },
      { call: 'onchain/networks/{network}/wallets/{address}/trades', gives: 'its swaps, newest first: kind, token addresses and amounts, volume_in_usd, tx_hash' },
      { call: 'onchain/networks/{network}/wallets/{address}/transfers', gives: 'raw token transfers in and out' },
    ],
  },
  {
    id: 'screener',
    answers: 'Which pools are worth looking at right now: trending, newly launched, or passing filters',
    keywords: ['screener', 'screen', 'trending', 'new', 'launch', 'launches', 'fresh', 'gem', 'memecoin', 'meme', 'degen', 'filter', 'scan', 'discover', 'graduate', 'pool'],
    calls: [
      { call: 'onchain/pools/megafilter', gives: 'pools on any network filtered by reserve, volume, fdv, age in hours, tx count, price change, taxes, holder_count_min, top_10_holders_percentage_max, checks="no_honeypot"; sort="h1_trending"|"h24_volume_usd_desc"; networks="solana", include="base_token"' },
      { call: 'onchain/networks/{network}/trending_pools', gives: 'trending pools with price change, volume, liquidity and unique buyers and sellers' },
      { call: 'onchain/networks/{network}/new_pools', gives: 'the newest pools on a network' },
      { call: 'onchain/pools/trending_search', gives: 'what people are searching for right now, across networks' },
    ],
  },
  {
    id: 'pool_flow',
    answers: 'Who is buying and selling this pool right now, big trades and price candles',
    keywords: ['trade', 'trades', 'flow', 'buy', 'sell', 'buyer', 'seller', 'volume', 'whale', 'candle', 'ohlcv', 'chart', 'pool', 'dex', 'swap', 'live', 'pressure'],
    calls: [
      { call: 'onchain/networks/{network}/tokens/{token}/pools', gives: 'the pools a token trades in: start here to get a pool address from a token' },
      { call: 'onchain/networks/{network}/pools/{pool}', gives: 'price, reserve_in_usd, fdv, volume and transactions {buys, sells, buyers, sellers} for 5m, 1h, 6h, 24h' },
      { call: 'onchain/networks/{network}/pools/{pool}/trades', gives: 'latest 300 trades: kind, volume_in_usd, tx_from_address, time; trade_volume_in_usd_greater_than=10000 keeps the big ones' },
      { call: 'onchain/networks/{network}/pools/{pool}/ohlcv/{day|hour|minute}', gives: 'ohlcv_list of [seconds, o, h, l, c, volume]; aggregate=, limit=' },
    ],
  },
  {
    id: 'narratives',
    answers: 'Where is money rotating: which sectors and on-chain categories are heating up',
    keywords: ['narrative', 'sector', 'category', 'rotation', 'rotating', 'theme', 'ai', 'meme', 'rwa', 'defi', 'heating'],
    calls: [
      { call: 'onchain/categories', gives: 'DEX categories with volume_change_percentage for 1h, 6h, 12h, 24h, volume, fdv, liquidity; sort="h6_volume_percentage_desc"' },
      { call: 'onchain/categories/{category_id}/pools', gives: 'the pools inside one category' },
      { call: 'coins/categories', gives: 'sectors with market cap, 24h change and volume' },
    ],
  },
  {
    id: 'market',
    answers: 'How is the whole market: prices, biggest movers, total market cap and fear and greed',
    keywords: ['price', 'market', 'cap', 'mcap', 'coin', 'gainer', 'loser', 'mover', 'dominance', 'fear', 'greed', 'sentiment', 'overview', 'rank', 'volume'],
    calls: [
      { call: 'simple/price', gives: 'live prices: ids="solana,bitcoin", vs_currencies="usd", include_24hr_change=True' },
      { call: 'coins/markets', gives: 'vs_currency="usd": price, mcap, fdv, volume, 24h change, ath per coin; price_change_percentage="1h,7d"; category=' },
      { call: 'coins/top_gainers_losers', gives: 'top 30 up and down: vs_currency="usd", duration="1h"|"24h"|"7d"' },
      { call: 'coins/megafilter', gives: 'coins filtered by mcap, volume, fdv, price change; vs_currency="usd"' },
      { call: 'global', gives: 'total market cap, BTC and ETH dominance' },
      { call: 'global/fear_and_greed_chart', gives: 'fear and greed history; days=' },
    ],
  },
  {
    id: 'history',
    answers: 'Price, market cap and volume history of a coin, for backtests and comparisons',
    keywords: ['history', 'historical', 'backtest', 'return', 'volatility', 'drawdown', 'trend', 'correlation', 'daily', 'hourly', 'compare', 'performance'],
    calls: [
      { call: 'coins/{id}/market_chart', gives: 'prices, market_caps, total_volumes as [ms, value]; vs_currency="usd", days=' },
      { call: 'coins/{id}/ohlc/range', gives: 'candles between two unix times: vs_currency="usd", from=, to=, interval="daily"|"hourly"' },
      { call: 'search', gives: 'query= finds a coin id from a name or symbol' },
    ],
  },
  {
    id: 'derivatives',
    answers: 'Leverage: funding rates, open interest and perpetual volume',
    keywords: ['funding', 'open', 'interest', 'perp', 'perpetual', 'futures', 'derivative', 'leverage', 'basis', 'squeeze'],
    calls: [
      { call: 'derivatives', gives: 'perps and futures: market, symbol, funding_rate, open_interest, volume_24h, basis; coin_ids=, order="open_interest_desc"' },
      { call: 'derivatives/exchanges', gives: 'open interest and volume per venue' },
    ],
  },
  {
    id: 'treasuries',
    answers: 'Which companies and governments hold a coin, what it cost them and what they just bought',
    keywords: ['treasury', 'company', 'companies', 'government', 'institution', 'corporate', 'holding', 'strategy', 'etf'],
    calls: [
      { call: 'companies/public_treasury/{coin_id}', gives: 'each company: total_holdings, value, entry cost (also governments/public_treasury/{coin_id})' },
      { call: 'public_treasury/{entity_id}/transaction_history', gives: 'its buys and sells over time' },
      { call: 'entities/list', gives: 'entity ids' },
    ],
  },
  {
    id: 'news',
    answers: 'What happened: latest news and why a coin is moving',
    keywords: ['news', 'why', 'headline', 'event', 'announcement', 'listing', 'catalyst'],
    calls: [
      { call: 'news', gives: 'latest articles; coin_id= for one coin' },
      { call: 'insights', gives: "CoinGecko's written notes on why coins moved" },
      { call: 'search/trending', gives: 'trending coins, categories and NFTs' },
    ],
  },
];

const MATCHES_PER_SUB_GOAL = 3;

function score(source: CoinGeckoSource, words: string[]): number {
  const strong = new Set(source.keywords);
  const weak = new Set(tokens(source.answers));
  return words.reduce((sum, w) => sum + (strong.has(w) ? 3 : weak.has(w) ? 1 : 0), 0);
}

export function matchCoinGecko(query: string): CoinGeckoSource[] {
  const words = tokens(query);
  return COINGECKO_SOURCES.map(source => ({ source, score: score(source, words) }))
    .filter(m => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MATCHES_PER_SUB_GOAL)
    .map(m => m.source);
}

export const describeCoinGecko = ({ keywords: _, ...source }: CoinGeckoSource) => source;

export const COINGECKO_USAGE = [
  'CoinGecko is built in: in a python cell `data = await coingecko("path", name=value)` returns the parsed JSON, in cloud, live and scheduled notebooks alike, with no key, import or setup. Fill {network} (solana, eth, base, bsc, arbitrum) and addresses into the path.',
  'Prefer it to SQL for prices, markets, DEX pools, trades, holders, wallets and anything that should stay live or rerun on a schedule, since it spends no query credits. Use Dune or Sandworm data for what it lacks, such as decoded contract events.',
  'On-chain answers are JSON:API: rows are under ["data"], fields under ["attributes"], and most numbers arrive as strings, so convert them.',
  'An answer is shared for 15 seconds to an hour, so polling faster than every 20 seconds gains nothing, and each user gets about 60 new calls a minute: never loop over more than a few dozen addresses.',
  'Name CoinGecko (GeckoTerminal for on-chain data) as the source under each chart. If a call fails, say so and never invent data.',
].join(' ');
