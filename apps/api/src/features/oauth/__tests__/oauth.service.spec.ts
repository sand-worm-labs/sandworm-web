import { Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import { OauthClientsService } from '../oauth-clients.service';
import { OauthService } from '../oauth.service';

// One of our own apps signing a person in with "Sign in with Sandworm". Redis and the token issuing are faked: what is tested is who the app
// is, where it can be sent back to, and that a code is worth nothing without the app's secret.
const SECRET = 'a-long-shared-secret-of-32-chars!!';
const STOCKS = {
  id: 'stocks',
  name: 'Sandworm Stocks',
  secrets: [SECRET],
  redirectUris: ['https://stocks.test/callback'],
};
const MCP = 'http://localhost:3101/mcp';
const VERIFIER = 'a-verifier';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

function setup(apps: object[] = [STOCKS]) {
  const config = {
    getOrThrow: (key: string) =>
      key === 'oauth' ? { apps } : { resource: MCP, introspectKey: 'k' },
  } as any;
  const store = new Map<string, string>();
  const redis = {
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string) => void store.set(k, v),
    del: async (k: string) => void store.delete(k),
  } as any;
  const authService = {
    issueTokenPair: jest.fn().mockResolvedValue({
      accessToken: 'access',
      refreshToken: 'refresh',
      accessTokenExpires: new Date(Date.now() + 900_000),
      refreshTokenExpires: new Date(Date.now() + 604_800_000),
    }),
    refreshTokens: jest.fn().mockResolvedValue({
      accessToken: 'access-2',
      refreshToken: 'refresh-2',
      accessTokenExpires: new Date(Date.now() + 900_000),
      refreshTokenExpires: new Date(Date.now() + 604_800_000),
    }),
  };
  const clients = new OauthClientsService(config, redis);
  return {
    oauth: new OauthService(redis, clients, authService as any),
    clients,
    authService,
  };
}

const query = (over: object = {}) => ({
  response_type: 'code',
  client_id: 'stocks',
  redirect_uri: 'https://stocks.test/callback',
  code_challenge: CHALLENGE,
  code_challenge_method: 'S256',
  state: 'xyz',
  ...over,
});

async function codeFor(oauth: OauthService) {
  const params = await oauth.validateAuthorizeParams(query());
  return oauth.issueCode(params, 'user-7');
}

const swap = (code: string, over: object = {}) => ({
  code,
  codeVerifier: VERIFIER,
  redirectUri: 'https://stocks.test/callback',
  clientId: 'stocks',
  clientSecret: SECRET,
  ...over,
});

describe('OauthService, for one of our own apps', () => {
  afterEach(() => jest.restoreAllMocks());

  it('lets the app ask for a person with no resource, and shows its name on the consent page', async () => {
    const { oauth } = setup();
    const params = await oauth.validateAuthorizeParams(query());

    expect(params).toMatchObject({
      clientId: 'stocks',
      clientName: 'Sandworm Stocks',
    });
  });

  it('swaps the code, with the app secret, for the same tokens a login gives', async () => {
    const { oauth, authService } = setup();
    const tokens = await oauth.exchangeCode(swap(await codeFor(oauth)));

    expect(authService.issueTokenPair).toHaveBeenCalledWith('user-7');
    expect(tokens).toMatchObject({
      accessToken: 'access',
      refreshToken: 'refresh',
    });
  });

  it('refuses a wrong or missing secret, and leaves the code unused so a stolen one can not be burnt', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { oauth, authService } = setup();
    const code = await codeFor(oauth);

    await expect(
      oauth.exchangeCode(swap(code, { clientSecret: 'wrong' })),
    ).rejects.toThrow('client_secret is invalid');
    await expect(
      oauth.exchangeCode(swap(code, { clientSecret: undefined })),
    ).rejects.toThrow('client_secret is invalid');
    expect(authService.issueTokenPair).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('app=stocks'));

    await expect(oauth.exchangeCode(swap(code))).resolves.toBeDefined();
  });

  it('only sends the person back to a redirect URL the app is set up with', async () => {
    const { oauth } = setup();

    await expect(
      oauth.validateAuthorizeParams(
        query({ redirect_uri: 'https://evil.test/callback' }),
      ),
    ).rejects.toThrow('redirect_uri is not registered');
  });

  it('still needs PKCE, even with a secret', async () => {
    const { oauth } = setup();
    const code = await codeFor(oauth);

    await expect(
      oauth.exchangeCode(swap(code, { codeVerifier: 'not-it' })),
    ).rejects.toThrow('code_verifier does not match');
  });

  it("does not take another app's code, or the app's id with someone else's secret", async () => {
    const other = {
      ...STOCKS,
      id: 'other',
      secrets: ['another-secret-of-at-least-32-chars!'],
    };
    const { oauth } = setup([STOCKS, other]);
    const code = await codeFor(oauth);

    await expect(
      oauth.exchangeCode(
        swap(code, { clientId: 'other', clientSecret: other.secrets[0] }),
      ),
    ).rejects.toThrow('client_id does not match');
    await expect(
      oauth.exchangeCode(swap(code, { clientSecret: other.secrets[0] })),
    ).rejects.toThrow('client_secret is invalid');
  });

  it('takes either of two secrets while one is being changed, and says which was used', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const next = 'the-new-secret-of-at-least-32-chars!!';
    const { oauth } = setup([{ ...STOCKS, secrets: [SECRET, next] }]);

    await oauth.exchangeCode(
      swap(await codeFor(oauth), { clientSecret: next, ip: '1.2.3.4' }),
    );
    await oauth.exchangeCode(swap(await codeFor(oauth)));

    expect(log).toHaveBeenNthCalledWith(
      1,
      'App signed a person in: app=stocks user=user-7 ip=1.2.3.4 secret=1',
    );
    expect(log).toHaveBeenNthCalledWith(2, expect.stringContaining('secret=0'));
  });

  it('never logs the secret, the code or the tokens', async () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const { oauth } = setup();
    const code = await codeFor(oauth);
    await oauth
      .exchangeCode(swap(code, { clientSecret: 'wrong' }))
      .catch(() => undefined);
    await oauth.exchangeCode(swap(code));

    const everything = JSON.stringify([...log.mock.calls, ...warn.mock.calls]);
    for (const hidden of [SECRET, 'wrong', code, 'access', 'refresh'])
      expect(everything).not.toContain(hidden);
  });

  it('renews with the refresh token, and asks for the secret when the app says who it is', async () => {
    const { oauth, authService } = setup();

    await expect(
      oauth.refresh('old', { clientId: 'stocks', clientSecret: SECRET }),
    ).resolves.toMatchObject({ accessToken: 'access-2' });
    await expect(
      oauth.refresh('old', { clientId: 'stocks', clientSecret: 'wrong' }),
    ).rejects.toThrow('client_secret is invalid');
    expect(authService.refreshTokens).toHaveBeenCalledTimes(1);
  });

  it('leaves the MCP clients as they were: the MCP resource is still required, and no secret is asked for', async () => {
    const { oauth, clients } = setup();
    await clients.save({
      clientId: 'claude',
      redirectUris: ['http://127.0.0.1:9/cb'],
    });
    const mcpQuery = query({
      client_id: 'claude',
      redirect_uri: 'http://127.0.0.1:9/cb',
    });

    await expect(oauth.validateAuthorizeParams(mcpQuery)).rejects.toThrow(
      'resource does not match',
    );
    const params = await oauth.validateAuthorizeParams({
      ...mcpQuery,
      resource: MCP,
    });
    const code = await oauth.issueCode(params, 'user-7');

    await expect(
      oauth.exchangeCode({
        code,
        codeVerifier: VERIFIER,
        redirectUri: 'http://127.0.0.1:9/cb',
        clientId: 'claude',
      }),
    ).resolves.toBeDefined();
  });
});
