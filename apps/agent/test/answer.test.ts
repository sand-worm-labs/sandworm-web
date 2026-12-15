import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { Agent } from '@mastra/core/agent';
import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { answer, modelFor } from '../src/agent.ts';
import { createTokenBudget } from '../src/budget.ts';
import { delegationFor } from '../src/team.ts';
import { OUT_OF_CREDIT } from '../src/out-of-credit.ts';

// A stand-in for OpenRouter that refuses every call as a workspace key with no credit left.
test('a model call refused for credit ends in the out-of-credit message', async () => {
  const server = createServer((_, res) => {
    res.writeHead(402, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'Insufficient credits', code: 402 } }));
  }).listen(0);
  process.env.AI_OPENROUTER_BASE_URL = `http://localhost:${(server.address() as AddressInfo).port}`;
  try {
    const agent = new Agent({ id: 'test', name: 'Test', instructions: 'Answer.', model: modelFor('stand-in/model', 'key') });
    await assert.rejects(answer(agent, 'hello', { userId: 'u' }), { message: OUT_OF_CREDIT });
  } finally {
    server.close();
  }
});

// A stand-in that asks for a tool until it is told it may call none
test('a run ends when its tokens are spent, with an answer and no step or time limit', async () => {
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const isToldToAnswer = JSON.parse(body).tool_choice === 'none';
    const message = isToldToAnswer
      ? { role: 'assistant', content: 'Done.' }
      : { role: 'assistant', content: null, tool_calls: [{ id: 'c', type: 'function', function: { name: 'ping', arguments: '{}' } }] };
    const choices = [{ index: 0, message, finish_reason: isToldToAnswer ? 'stop' : 'tool_calls' }];
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id: 'x', created: 0, model: 'm', choices, usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
  }).listen(0);
  process.env.AI_OPENROUTER_BASE_URL = `http://localhost:${(server.address() as AddressInfo).port}`;
  try {
    const budget = createTokenBudget(10);
    const ping = createTool({ id: 'ping', description: 'Ping.', inputSchema: z.object({}), execute: async () => 'pong' });
    const agent = new Agent({ id: 'test', name: 'Test', instructions: 'Answer.', model: modelFor('stand-in/model', 'key'), tools: { ping }, defaultOptions: budget.limits });
    assert.equal(await answer(agent, 'hello', { userId: 'u' }), 'Done.');
    assert.equal(budget.spent(), 12);
  } finally {
    server.close();
  }
});

test('a spent budget hands no more work to a sub-agent', () => {
  const budget = createTokenBudget(10);
  const start = delegationFor(budget).onDelegationStart as unknown as () => { proceed: boolean };
  assert.equal(start().proceed, true);
  budget.limits.onStepFinish({ usage: { totalTokens: 10 } });
  assert.equal(start().proceed, false);
});
