import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finalAnswer } from '../src/agent.ts';
import { isOutOfCredit } from '../src/out-of-credit.ts';

const step = (text: string, tools = 0) => ({ text, toolCalls: Array(tools).fill({}) });

test('the answer is what was said after the last tool step, not the lines before each step', () => {
  assert.equal(finalAnswer([step("I'll add a cell", 1), step('Ran it', 1), step('Linea gas is 0.02 gwei, 99% below Ethereum.')]), 'Linea gas is 0.02 gwei, 99% below Ethereum.');
});

test('work with nothing said after it is reported as unfinished, never as done', () => {
  assert.match(finalAnswer([step("I'll add a cell", 1)]), /stopped before I could finish/);
});

test('an answer with no tool steps is given as it is', () => {
  assert.equal(finalAnswer([step('Hello')]), 'Hello');
});

test('out of credit is a 402, or a 403 for a spent key limit, at any depth of the error', () => {
  assert.ok(isOutOfCredit({ statusCode: 402 }));
  assert.ok(isOutOfCredit({ statusCode: 403, message: 'Key limit exceeded' }));
  assert.ok(isOutOfCredit({ message: 'wrapped', cause: { statusCode: 402 } }));
  assert.ok(!isOutOfCredit({ statusCode: 403, message: 'Forbidden' }));
  assert.ok(!isOutOfCredit(new Error('boom')));
});
