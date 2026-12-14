import { freshnessOf } from '../coingecko.endpoints';
import { issuePass, readPass } from '../coingecko.pass';
import { CoinGeckoService } from '../coingecko.service';

function makeService({ apiKey = 'key', maxPerMinute = 400 } = {}) {
  const settings: Record<string, unknown> = { 'coingecko.apiKey': apiKey, 'coingecko.maxPerMinute': maxPerMinute };
  const config = { get: (k: string) => settings[k], getOrThrow: (k: string) => settings[k] } as any;
  return new CoinGeckoService(config);
}

const reply = (status: number, body = '{}') => Promise.resolve(new Response(body, { status }));

describe('CoinGecko gateway', () => {
  let fetchMock: jest.SpyInstance;
  beforeEach(() => {
    fetchMock = jest.spyOn(global, 'fetch').mockImplementation(() => reply(200, '{"ok":1}'));
  });
  afterEach(() => fetchMock.mockRestore());

  it('serves the read endpoints and nothing else', () => {
    expect(freshnessOf('onchain/networks/solana/trending_pools')).toBe(15);
    expect(freshnessOf('onchain/wallets/7xKX/pnl')).toBe(60);
    expect(freshnessOf('coins/list')).toBe(3600);
    expect(freshnessOf('coins/bitcoin')).toBe(60);
    for (const path of ['key', 'onchain/tokens/multi', 'coins/../key', 'coins/a/b/c/d', 'https://evil.test', '']) {
      expect(freshnessOf(path)).toBeNull();
    }
  });

  it('shares one call between everyone asking for the same thing', async () => {
    const service = makeService();
    const [a, b] = await Promise.all([
      service.get('search/trending', { a: '1', b: '2' }, 'ann'),
      service.get('search/trending', { b: '2', a: '1' }, 'ben'),
    ]);
    await service.get('search/trending', { a: '1', b: '2' }, 'cat');

    expect(a).toEqual(b);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://pro-api.coingecko.com/api/v3/search/trending?a=1&b=2');
  });

  it('never takes a key from the caller', async () => {
    await makeService().get('search', { query: 'sol', x_cg_pro_api_key: 'theirs' }, 'ann');
    expect(fetchMock.mock.calls[0][0]).not.toContain('theirs');
  });

  it('stops one caller from using up the minute', async () => {
    const service = makeService();
    for (let i = 0; i < 60; i++) await service.get('search', { query: String(i) }, 'ann');

    await expect(service.get('search', { query: 'more' }, 'ann')).rejects.toMatchObject({ status: 429 });
    await expect(service.get('search', { query: 'more' }, 'ben')).resolves.toMatchObject({ status: 200 });
  });

  it('keeps everyone together under the plan limit', async () => {
    const service = makeService({ maxPerMinute: 1 });
    await service.get('global', {}, 'ann');
    await expect(service.get('search/trending', {}, 'ben')).rejects.toMatchObject({ status: 429 });
  });

  it('remembers a refusal briefly but never a server error', async () => {
    const service = makeService();
    fetchMock.mockImplementation(() => reply(404));
    await service.get('coins/nope', {}, 'ann');
    await service.get('coins/nope', {}, 'ann');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockImplementation(() => reply(500));
    await service.get('global', {}, 'ann');
    await service.get('global', {}, 'ann');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('says so when no key is set', async () => {
    await expect(makeService({ apiKey: '' }).get('global', {}, 'ann')).rejects.toMatchObject({ status: 503 });
  });

  it('accepts only a pass it signed that has not expired', () => {
    const pass = issuePass('ws-1', 'secret', 0);
    expect(readPass(pass, 'secret', 1000)).toBe('ws-1');
    expect(readPass(pass, 'other', 1000)).toBeNull();
    expect(readPass(pass.replace('ws-1', 'ws-2'), 'secret', 1000)).toBeNull();
    expect(readPass(pass, 'secret', 31 * 24 * 60 * 60 * 1000)).toBeNull();
    expect(readPass('junk', 'secret')).toBeNull();
  });
});
