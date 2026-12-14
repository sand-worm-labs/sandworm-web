import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { COINGECKO_SOURCES, COINGECKO_USAGE, matchCoinGecko } from '../coingecko.ts';

const first = (query: string) => matchCoinGecko(query)[0]?.id;

test('a trader\'s question reaches the CoinGecko data that answers it', () => {
  assert.equal(first('is this token a honeypot or a rug'), 'token_safety');
  assert.equal(first('most profitable traders of BONK'), 'smart_money');
  assert.equal(first('what does this wallet hold and its pnl'), 'wallet');
  assert.equal(first('screen newly launched memecoin pools'), 'screener');
  assert.equal(first('buy and sell pressure with big trades'), 'pool_flow');
  assert.equal(first('which narrative is money rotating into'), 'narratives');
  assert.equal(first('perp funding and open interest'), 'derivatives');
  assert.equal(first('companies holding solana in their treasury'), 'treasuries');
});

test('an unrelated sub-goal is offered none of it', () => {
  assert.deepEqual(matchCoinGecko('decode calldata of a proposal'), []);
});

// The API refuses any path it does not list, so a catalog entry it lacks would fail when a cell runs
test('every call in the catalog is one the API serves', () => {
  const served = readFileSync(new URL('../../../../../api/src/features/coingecko/coingecko.endpoints.ts', import.meta.url), 'utf8');
  const patterns = [...served.matchAll(/^\s+'([^']+)',$/gm)].map(m => m[1]!.split('/'));
  const isServed = (path: string) => {
    const parts = path.split('/');
    return patterns.some(p => p.length === parts.length && p.every((part, i) => part === '*' || part === parts[i]));
  };
  for (const { call } of COINGECKO_SOURCES.flatMap(s => s.calls)) {
    assert.ok(isServed(call.replace(/\{[^}]+\}/g, 'x')), call);
  }
});

test('the guidance names the function both runtimes define', () => {
  assert.match(COINGECKO_USAGE, /await coingecko\(/);
});
