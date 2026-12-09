// The Stocks MCP server: everything a person can do in Sandworm Stocks, for their own agent to do for them
export const stocksMcpUrl = import.meta.env.PUBLIC_STOCKS_MCP_URL ?? 'https://mcp.stocks.sandwormlab.xyz/mcp';

export const stocksMcpClients = [
	{
		name: 'Claude Code',
		note: 'Run this, then type /mcp and sign in.',
		code: `claude mcp add --transport http sandworm-stocks ${stocksMcpUrl}`,
	},
	{
		name: 'Claude (web and desktop)',
		note: 'Settings → Connectors → Add custom connector, then paste the address.',
		code: stocksMcpUrl,
	},
	{
		name: 'Cursor',
		note: 'Add it to ~/.cursor/mcp.json.',
		code: `{
  "mcpServers": {
    "sandworm-stocks": { "url": "${stocksMcpUrl}" }
  }
}`,
	},
];

export const stocksMcpPrompts = [
	'Build me a strategy for chip stocks I would hold for five years, and show me the rules first.',
	'Backtest an equal-weight basket of NVDA, AMD and AVGO and read me the report.',
	'How did my strategies do this week? Rebalance the one that drifted.',
];
