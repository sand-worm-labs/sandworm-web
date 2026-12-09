import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { Agent } from '@mastra/core/agent';
import { answer, modelFor } from '../src/agent.ts';
import { OUT_OF_CREDIT } from '../src/out-of-credit.ts';

// A stand-in for OpenRouter that refuses every call as a workspace key with no credit left.
test('a model call refused for credit ends in the out-of-credit message', async () => {
  const server = createServer((_, res) => {
    res.writeHead(402, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'Insufficient credits', code: 402 } }));
  }).listen(0);
  process.env.AI_OPENROUTER_BASE_URL = `http://localhost:${(server.address() as AddressInfo).port}`;
  try {
    const agent = new Agent({ id: 'test', name: 'Test', instructions: 'Answer.', model: modelFor('stand-in/model', 'key') });
    await assert.rejects(answer(agent, 'hello', { userId: 'u', maxSteps: 1, seconds: 30 }), { message: OUT_OF_CREDIT });
  } finally {
    server.close();
  }
});

// A stand-in that never answers. Mastra gives a timed-out run back as "aborted" with nothing said, not as an error.
test('a run cut off by its time limit says it took too long, never an empty answer', async () => {
  const server = createServer(() => {}).listen(0);
  process.env.AI_OPENROUTER_BASE_URL = `http://localhost:${(server.address() as AddressInfo).port}`;
  try {
    const agent = new Agent({ id: 'test', name: 'Test', instructions: 'Answer.', model: modelFor('stand-in/model', 'key') });
    await assert.rejects(answer(agent, 'hello', { userId: 'u', maxSteps: 1, seconds: 1 }), { message: /took too long/ });
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
