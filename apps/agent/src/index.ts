import { createServer, type ServerResponse } from 'node:http';
import { Agent } from '@mastra/core/agent';
import { answer, modelFor, notebookAgent, type Context, type ToolCall } from './agent.ts';
import { endJob, isCancelled, jobStream, startJob } from './events.ts';
import { askUserTool, type FollowUp } from './ask-user.ts';

// The routes, bodies and answers the API calls the AI service with.
interface Request {
  model: string;
  openrouter_api_key: string;
  context: Context;
  messages?: { role: 'system' | 'user' | 'assistant' | 'tool'; content: string }[];
  job_id?: string;
  derived_context?: string;
  max_tokens?: number;
  block_id?: string;
  prompt?: string;
  error_message?: string;
}

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const CELL_TOOLS = ['get_notebook', 'update_cell', 'run_notebook', 'get_run_results'];
const KIND = { code: 'Python code', sql: 'SQL query', markdown: 'markdown' } as const;
const CARD = { add_cell: 'created', update_cell: 'edited' } as const;

async function runChat(req: Request, jobId: string) {
  const chatId = req.context.chat_id!;
  const stream = jobStream(jobId, chatId);
  const stop = new AbortController();
  let close = async () => {};
  const asked: { followUp?: FollowUp } = {};
  try {
    await stream.start();
    const built = await notebookAgent({
      context: req.context,
      chatTools: { ask_user: askUserTool(asked) },
      model: req.model,
      apiKey: req.openrouter_api_key,
      question: req.messages?.findLast(m => m.role === 'user')?.content ?? '',
      async onCall({ name, args, text, isError, ms }: ToolCall) {
        if (await isCancelled(jobId)) stop.abort();
        if (!isError && name in CARD) {
          const cell = JSON.parse(text).cell;
          if (cell?.id) await stream.cell(CARD[name as keyof typeof CARD], cell, args);
        }
        await stream.thinking(`${isError ? 'Failed' : 'Ran'} ${name}`, ms);
      },
    });
    close = built.close;
    const reply = await answer(built.agent, (req.messages ?? []).filter(m => m.role !== 'tool') as never, {
      userId: req.context.user_id,
      maxSteps: Number(process.env.AGENT_MAX_STEPS || 60),
      seconds: Number(process.env.AGENT_MAX_SECONDS || 600),
      signal: stop.signal,
      maxTokens: req.max_tokens,
    });
    await stream.text(reply);
    await stream.stop(asked.followUp);
  } catch (error) {
    if (stop.signal.aborted) await stream.stop();
    else await stream.error((error as Error).message);
  } finally {
    await close();
    await endJob(chatId, jobId);
  }
}

// An edit, fix or rename: the agent narrowed to the tools that job needs, with the MCP server recording its calls.
async function narrowJob(req: Request, signal: AbortSignal, tools: string[], instructions: string, prompt: string) {
  const calls: ToolCall[] = [];
  const { agent, close } = await notebookAgent({
    context: req.context,
    model: req.model,
    apiKey: req.openrouter_api_key,
    tools,
    instructions,
    question: prompt,
    log: true,
    onCall: async call => void calls.push(call),
  });
  try {
    await answer(agent, prompt, { userId: req.context.user_id, maxSteps: 12, seconds: 180, signal });
  } finally {
    await close();
  }
  return calls;
}

async function editCell(kind: keyof typeof KIND, action: string, req: Request, signal: AbortSignal) {
  const cell = req.block_id!;
  const task = action === 'fix' ? `Fix cell ${cell}. It failed with:\n${req.error_message}` : `Edit cell ${cell}: ${req.prompt}`;
  const calls = await narrowJob(
    req,
    signal,
    kind === 'markdown' ? ['update_cell'] : CELL_TOOLS,
    `Change only cell ${cell}. Write its complete new ${KIND[kind]} with update_cell: raw ${KIND[kind]}, never wrapped in code fences.` +
      (kind === 'markdown' ? '' : ' Then run_notebook with only that cell, read get_run_results, and fix it with update_cell until it runs.'),
    task,
  );
  const written = calls.filter(c => c.name === 'update_cell');
  if (!written.some(c => !c.isError)) throw new HttpError(502, written.at(-1)?.text ?? 'The cell was not changed.');
  return { cell_id: cell, updated: true };
}

async function renameNotebook(req: Request, signal: AbortSignal) {
  const calls = await narrowJob(
    req,
    signal,
    ['edit_notebook'],
    'You title data notebooks. Write a title of 3 to 8 words from what the notebook actually does, with no quotes and no trailing punctuation, different from the current one, and without generic words like "Notebook" or "Analysis" on their own. Apply it with edit_notebook.',
    'Give this notebook a new title.',
  );
  const renamed = calls.find(c => c.name === 'edit_notebook' && !c.isError);
  if (!renamed) throw new HttpError(502, 'The notebook was not renamed.');
  return { title: renamed.args.title };
}

async function chatTitle(req: Request) {
  const first = req.messages?.find(m => m.role === 'user');
  if (!first) return { title: 'New Chat' };
  const agent = new Agent({
    id: 'chat-title',
    name: 'Chat title',
    model: modelFor(req.model, req.openrouter_api_key),
    instructions: `${req.derived_context ? `${req.derived_context}\n\n` : ''}Generate a short, concise title for this conversation.\n3-6 words max. No punctuation. No quotes. Just the title.`,
  });
  return { title: (await answer(agent, first.content, { userId: req.context.user_id, maxSteps: 1, seconds: 60 })).trim() };
}

async function route(path: string, req: Request, signal: AbortSignal) {
  if (path === '/chat/completions') {
    const jobId = req.job_id ?? crypto.randomUUID();
    await startJob(req.context.chat_id!, jobId);
    void runChat(req, jobId);
    return { job_id: jobId, active: false };
  }
  if (path === '/chat/title') return chatTitle(req);
  if (path === '/notebook/title') return renameNotebook(req, signal);
  const [, kind, action] = path.split('/');
  if (kind in KIND && (action === 'edit' || (action === 'fix' && kind !== 'markdown'))) {
    return editCell(kind as keyof typeof KIND, action, req, signal);
  }
  throw new HttpError(404, 'Not found');
}

const send = (res: ServerResponse, status: number, body: unknown) =>
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));

createServer(async (request, res) => {
  if (request.url === '/health') return send(res, 200, { status: 'ok' });
  if (request.headers['x-handshake-token'] !== process.env.AI_HANDSHAKE_TOKEN) {
    return send(res, 401, { detail: 'Invalid handshake token' });
  }
  // The API stops an edit by closing its request: whatever the agent is doing is cancelled with it.
  const stopped = new AbortController();
  res.on('close', () => res.writableEnded || stopped.abort());
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    send(res, 200, await route(request.url ?? '', JSON.parse(Buffer.concat(chunks).toString()), stopped.signal));
  } catch (error) {
    if (stopped.signal.aborted) return send(res, 499, { detail: 'The edit was stopped.' });
    send(res, error instanceof HttpError ? error.status : 500, { detail: (error as Error).message });
  }
}).listen(Number(process.env.PORT ?? 8000));
