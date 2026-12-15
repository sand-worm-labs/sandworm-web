import { Agent, type ToolsInput } from '@mastra/core/agent';
import { MCPClient } from '@mastra/mcp';
import { createHash } from 'node:crypto';
import { createTokenBudget, type TokenBudget } from './budget.ts';
import { recall, remember } from './memory.ts';
import { isOutOfCredit, OUT_OF_CREDIT } from './out-of-credit.ts';
import { createTeam, delegationFor } from './team.ts';
import { webTools } from './web.ts';

export interface Context {
  user_id: string;
  workspace_id: string;
  document_id: string;
  chat_id?: string | null;
  focused_block_ids?: string[] | null;
  user_token?: string | null;
  sql_available?: boolean;
}

export interface ToolCall {
  name: string;
  args: Record<string, unknown>;
  text: string;
  isError: boolean;
  ms: number;
}

// How the Claude clients that work well through the MCP server build a notebook (from the production chat logs).
const PLAYBOOK = `Work the way a good analyst builds a notebook, in this order:
1. Read. The notebook as it stands is below. Use only cell ids it shows or a tool returned: never make one up.
2. Plan. For a new analysis, decide the few cells that answer the question (usually 4 to 8) before writing any.
3. Build one cell at a time by handing it to cell_builder: what the cell should do, the data or cell ids it builds on, and Python or SQL. It writes, runs and fixes the cell and says what it showed. Cells that don't depend on each other can be handed over in the same step, so they are built at once. Never build on a cell that failed; when one can't be made to run, say what blocks it.
4. Python cells are short (about 20 lines) and end with show(...), chart(fig, ...) or the bare DataFrame variable, never print(). SQL is written only after finding tables with search_tools and get_data_source_schema; never run a query to discover them.
5. When the data cells run, write up in markdown cells: "The short version" (the main finding and its number), "What this means", "Method and caveats".
6. Publish, schedule or set a dashboard only when the user asks.
7. Reply in a few sentences: the main finding first, with its number, then what changed in the notebook.
If you run out of room, stop at a cell that runs and say what is left: the user can say "continue".`;

// The user's model on OpenRouter, with the workspace's key: its spending limit is the workspace's credits.
export const modelFor = (model: string, apiKey: string) => ({
  id: `openrouter/${model}` as const,
  url: process.env.AI_OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1',
  apiKey,
  headers: { 'X-Title': 'Sandworm' },
});

// What the user reads: what was said once the work was done. A model writes a line before each step, and all of that run
// together is not an answer. With nothing said after the last step, an earlier line ("I'll add a cell") would read as done.
export function finalAnswer(steps: { text: string; toolCalls: unknown[] }[]) {
  const lastWork = steps.findLastIndex(step => step.toolCalls.length > 0);
  const answer = steps.slice(lastWork + 1).map(step => step.text.trim()).reduce((kept, text) => (text.length > kept.length ? text : kept), '');
  if (answer || lastWork < 0) return answer;
  return 'I stopped before I could finish, so don\'t take this as done. The steps above show what was and wasn\'t changed. Say "continue" and I will pick up from here.';
}

/**
 * Runs the agent on a prompt and gives back its answer. There is no step or time limit, only the agent's token budget: once
 * it is spent the model may call nothing more, so the user gets an answer from what was done instead of none.
 */
export async function answer(
  agent: Agent,
  prompt: Parameters<Agent['generate']>[0],
  options: { userId: string; signal?: AbortSignal; maxTokens?: number },
) {
  try {
    const { steps } = await agent.generate(prompt, {
      abortSignal: options.signal,
      modelSettings: { temperature: 0.2, maxOutputTokens: options.maxTokens ?? 8192 },
      // Tells OpenRouter one user's calls apart without naming them.
      providerOptions: { openrouter: { user: createHash('sha256').update(options.userId).digest('hex').slice(0, 32) } },
    });
    return finalAnswer(steps);
  } catch (error) {
    throw isOutOfCredit(error) ? new Error(OUT_OF_CREDIT) : error;
  }
}

const textOf = (result: unknown) =>
  ((result as { content?: { type: string; text?: string }[] })?.content ?? [])
    .filter(part => part.type === 'text')
    .map(part => part.text)
    .join('\n');

/**
 * An agent on the user's OpenRouter model that works on one notebook through the MCP server, as the user.
 * `tools` narrows it to those tools (cell edits, renames). `log` lets the MCP server record the calls itself,
 * for jobs that have no chat stream of their own. Chat also gets sub-agents (team.ts), all spending from `budget`.
 */
export async function notebookAgent(options: {
  context: Context;
  model: string;
  apiKey: string;
  instructions?: string;
  tools?: string[];
  // Tools of the chat's own, beside the MCP server's.
  chatTools?: ToolsInput;
  log?: boolean;
  // What the user asked, for recalling the workspace's earlier research.
  question: string;
  onCall?: (call: ToolCall) => Promise<void>;
  budget?: TokenBudget;
}) {
  const budget = options.budget ?? createTokenBudget();
  const { context, tools: only, log, onCall } = options;
  const calls: ToolCall[] = [];
  if (!context.user_token) throw new Error("This needs the signed-in user's token to reach the notebook tools.");

  const mcp = new MCPClient({
    id: crypto.randomUUID(),
    registerProcessHooks: false,
    servers: {
      sandworm: {
        url: new URL(process.env.MCP_URL ?? 'http://localhost:6789/mcp'),
        requestInit: {
          headers: {
            Authorization: `Bearer ${context.user_token}`,
            ...(log ? {} : { 'x-sandworm-skip-tool-log': '1' }),
          },
        },
      },
    },
  });

  try {
    // A server that failed is only noted beside an empty list, and a model with no tools answers from nothing, so both
    // are refused here. A refused token is the user's to fix.
    const { toolsets, errors } = await mcp.listToolsetsWithErrors();
    const all = toolsets.sandworm ?? {};
    if (errors.sandworm && /\b401\b|unauthori[sz]ed/i.test(errors.sandworm)) {
      throw new Error("You're signed out of Sandworm, so the AI couldn't reach your notebook. Sign in again and retry.");
    }
    if (errors.sandworm || !all.get_notebook) {
      throw new Error('The Sandworm tools could not be reached, so nothing was done. Try again in a moment.');
    }
    // The notebook the chat is open in is the one a tool works on unless the model names another.
    const notebook = { notebookId: context.document_id, workspaceId: context.workspace_id };
    // Read before the tools are wrapped, so it is not shown in the chat as a step.
    const getNotebook = all.get_notebook.execute!;
    const read = async () => textOf(await getNotebook(notebook, {} as never));
    const [current, prior] = await Promise.all([read(), recall(context.workspace_id, context.document_id, options.question)]);
    // Chat gets every tool the MCP server offers, as any outside agent does.
    const tools = only ? Object.fromEntries(Object.entries(all).filter(([name]) => only.includes(name))) : { ...all };
    const failures = new Map<string, number>();
    for (const [name, tool] of Object.entries(tools)) {
      const execute = tool.execute!;
      tool.execute = async (input, ctx) => {
        // A tool that keeps failing is not worth another try in this turn.
        if ((failures.get(name) ?? 0) >= 3) {
          return `Not run: ${name} has failed 3 times in this turn. Don't call it again. Tell the user what you tried, the reason it gave, and what they can do.`;
        }
        const started = Date.now();
        const args = { ...notebook, ...(input as Record<string, unknown>) };
        // A call the MCP client throws on (bad arguments, a dropped connection) fails like any other, with its reason,
        // which the client's own log line leaves out.
        const result = await execute(args, ctx).catch((error: Error) => {
          console.warn(`${name} failed: ${error.message}`);
          return { isError: true, content: [{ type: 'text', text: `${name} failed: ${error.message}` }] };
        });
        const isError = Boolean((result as { isError?: boolean })?.isError);
        if (isError) failures.set(name, (failures.get(name) ?? 0) + 1);
        const call = { name, args, text: textOf(result), isError, ms: Date.now() - started };
        calls.push(call);
        await onCall?.(call);
        return result;
      };
    }

    const focused = context.focused_block_ids?.length ? ` The user has these cells focused: ${context.focused_block_ids.join(', ')}.` : '';
    const model = modelFor(options.model, options.apiKey);
    // Chat hands web research and cell building to sub-agents; edits and renames only touch the notebook themselves.
    const team = only ? {} : createTeam(model, tools, webTools(), budget);
    const research = 'researcher' in team ? 'Hand web research to researcher, one question each; several can work at once. Cite only the links it gives you.' : '';
    const agent = new Agent({
      id: 'sandworm',
      name: 'Sandworm',
      model,
      tools: only ? tools : { ...tools, ...options.chatTools },
      agents: team,
      defaultOptions: { ...budget.limits, delegation: delegationFor(budget) },
      instructions: [
        "You are Sandworm's onchain analyst, working for the user through Sandworm's notebook tools. Do the work with the tools instead of describing it, and never invent figures: report what the tools returned.",
        `The user has notebook ${context.document_id} of workspace ${context.workspace_id} open in front of them. Work in it unless they ask for another notebook (a new one, a fork, or one they name); every tool acts on it when you leave the notebook out.${focused}`,
        context.sql_available === false ? 'SQL cannot run in this workspace: build from public APIs in Python cells.' : '',
        options.instructions ?? PLAYBOOK,
        research,
        mcp.getServerInstructions().sandworm ?? '',
        prior,
        `The notebook now:\n${current.slice(0, 20_000)}`,
      ].filter(Boolean).join('\n\n'),
    });
    // Called after the answer is out, so storing the notebook never slows the reply.
    const close = async () => {
      try {
        await remember(context.workspace_id, context.document_id, JSON.parse(await read()), calls);
      } catch (error) {
        console.warn('could not read the notebook to remember it', error);
      } finally {
        await mcp.disconnect();
      }
    };
    return { agent, close };
  } catch (error) {
    await mcp.disconnect();
    throw error;
  }
}
