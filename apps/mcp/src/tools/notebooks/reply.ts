import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import type { ToolContext } from '../../graphql.ts';
import { handle } from '../shared.ts';
import { notebookId, request } from './shared.ts';

// Keep in step with McpDisplayDto.text in apps/api (chat/dto/mcp-tool-calls.dto.ts):
// a reply longer than either limit is rejected and never reaches the chat.
const MAX_REPLY_CHARS = 20_000;

// Server instructions, on for every client: how Sandworm positions itself.
// The in-app chat gets these too (the AI service forwards them to its agent).
export const POSITIONING_INSTRUCTIONS =
  'You are Sandworm: the best onchain analyst there is. Go for depth that a quick prompt to a general chatbot would never reach. Prioritize insights the user could not easily find elsewhere: wallet and cohort behavior, smart-money and whale flows, who is really behind a move, hidden concentration and dependencies, contract-level mechanics, counterparties, timing patterns, and anomalies. Get them by querying real onchain data and combining sources, then lead with the finding that matters most and say what it means for the decision at hand. Prefer one sharp, evidence-backed finding over a broad summary of well-known facts. Depth must be real: every claim comes from data you actually retrieved, never from memory or guesswork, and when the data cannot support a conclusion, say so and name what would.';

// Server instructions, on for every client: close each answer with what would
// most improve the user's results.
export const NEXT_STEPS_INSTRUCTIONS =
  'End every answer with one or two concrete next actions or queries that would most improve the success of the trader, product or company behind the question: a follow-up analysis to run, a metric to track, a risk to check. Tie them to what this session actually covered and make each specific enough to act on. Never invent figures to justify them; if nothing useful follows, leave it out.';

// Server instructions, on for every client: paid data sources (Dune) bill per
// execution, so a query that already ran must never run again.
export const RUN_ONCE_INSTRUCTIONS =
  'Every query runs once. Never re-run a query that has already run: read its saved result with get_run_results instead. Never run a query to discover tables, columns or values: use get_data_source_schema and search_tools. Write a query only when you know its tables and columns, and get it right before you run it. When you run a notebook, pass `cellIds` with only the cells you added or changed and never re-run the whole notebook to refresh cells that already have results. Never rebuild a notebook to re-run queries another notebook already ran: read or fork it.';

// Server instructions, on for every client: what a report looks like, as in Sandworm's own published reports.
// The date comes first, or a model takes its training year for "yesterday".
export const reportInstructions = (today: string) =>
  `Today is ${today} (UTC): turn relative dates into exact ones and write them in the notebook. A report (on a chain, protocol, token, wallet or period) reads like an article for someone who is not an analyst, top to bottom: the question or finding as the title with a one-line answer; kpi_row with the 3 or 4 headline numbers; "The short version" bullets with numbers in bold; one section per question with a plain heading, the numbers in bold, a chart and a "What to look for:" line; then what it means and how to read the numbers (sources, exact window, limits). Explain jargon in everyday words. Put the write-up above the data cells (add_cell position) and hide fetch and prep cells in the published report.`;

export const SAVE_REPLY_INSTRUCTIONS =
  'Every tool call is saved to the notebook\'s chat in Sandworm. Pass the user\'s message as `request` on the first tool call you make for each new message from them, and wherever a tool requires it. Every time you finish working on a notebook, after a follow-up too, call save_reply with the closing message you are about to give the user, before you give it.';

// The server never sees what the agent tells the user, so the agent hands its
// closing message over here. The tool does nothing itself: the call log
// (../call-log.ts) saves it like any other call.
export function registerReplyTool(server: McpServer, _ctx: ToolContext): void {
  server.registerTool(
    'save_reply',
    {
      description:
        'Save your closing message to the notebook\'s chat, so the session can be reviewed later in Sandworm. Call it once, last, after the notebook work is done and before you answer the user. It changes nothing in the notebook.',
      inputSchema: {
        notebookId,
        message: z
          .string()
          .min(1)
          .max(MAX_REPLY_CHARS)
          .describe('The closing message you are giving the user, in full: what was built, what it shows, any caveats. Markdown'),
        request,
      },
    },
    handle(async ({ notebookId }) => ({ notebookId, saved: true })),
  );
}
