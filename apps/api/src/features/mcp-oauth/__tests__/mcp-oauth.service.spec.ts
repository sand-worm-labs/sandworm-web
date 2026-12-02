import { randomBytes, createHash } from 'crypto';
import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OauthClientsService } from '@/features/oauth/oauth-clients.service';
import { OauthService } from '@/features/oauth/oauth.service';
import { McpOauthService } from '../mcp-oauth.service';

// End-to-end exercise of the whole register -> authorize -> code -> token ->
// introspect flow, with no Postgres/Redis/HTTP server involved: RedisService
// is an in-memory Map, and AuthService is a real @nestjs/jwt sign/verify
// against one fake in-memory user. The JWT round-trip is real; only the
// Postgres user lookup and the network transport are faked.
const SECRET = 'test-secret';
const FAKE_USER = { id: 'user-123', email: 'dev@example.com' };

function base64url(input: Buffer): string {
  return input.toString('base64url');
}

function makeService() {
  const config = {
    getOrThrow: (key: string) => {
      if (key === 'mcpOauth') return { resource: 'http://localhost:3101/mcp', introspectKey: 'test-introspect-key' };
      if (key === 'oauth') return { apps: [] };
      throw new Error(`unexpected config key ${key}`);
    },
  } as any;

  const store = new Map<string, string>();
  const redis = {
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string) => void store.set(k, v),
    del: async (k: string) => void store.delete(k),
  } as any;

  const jwt = new JwtService({});
  const authService = {
    issueTokenPair: async (userId: string) => {
      const [accessToken, refreshToken] = await Promise.all([
        jwt.signAsync({ sub: userId }, { secret: SECRET, expiresIn: '15m' }),
        jwt.signAsync({ sub: userId }, { secret: SECRET, expiresIn: '7d' }),
      ]);
      const now = Date.now();
      return {
        accessToken,
        refreshToken,
        accessTokenExpires: new Date(now + 15 * 60 * 1000),
        refreshTokenExpires: new Date(now + 7 * 24 * 60 * 60 * 1000),
      };
    },
    refreshTokens: async (raw: string) => {
      try {
        const { sub } = await jwt.verifyAsync<{ sub: string }>(raw, { secret: SECRET });
        return authService.issueTokenPair(sub);
      } catch {
        throw new UnauthorizedException('Invalid or expired refresh token');
      }
    },
    validateTokenAndGetUser: async (token: string) => {
      try {
        const payload = await jwt.verifyAsync<{ sub: string }>(token, { secret: SECRET });
        if (payload.sub !== FAKE_USER.id) return null;
        return { id: FAKE_USER.id, hash: token, user: FAKE_USER, roles: [] };
      } catch {
        return null;
      }
    },
  } as any;

  const clients = new OauthClientsService(config, redis);
  return {
    service: new McpOauthService(config, clients, authService),
    oauth: new OauthService(redis, clients, authService),
  };
}

async function registerAndAuthorize(service: McpOauthService, oauth: OauthService) {
  const client = await service.registerClient({
    redirect_uris: ['http://127.0.0.1:9999/callback'],
    client_name: 'Test Client',
  });

  const codeVerifier = base64url(randomBytes(32));
  const codeChallenge = base64url(createHash('sha256').update(codeVerifier).digest());
  const authorizeParams = await oauth.validateAuthorizeParams({
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: client.redirect_uris[0],
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    resource: 'http://localhost:3101/mcp',
    state: 'xyz',
  });

  return { client, codeVerifier, authorizeParams };
}

// The MCP clients' whole way in: the shared OAuth server (features/oauth) plus what only MCP adds (registering, introspecting)
describe('MCP OAuth', () => {
  it('runs the full register -> authorize -> code -> token -> introspect flow', async () => {
    const { service, oauth } = makeService();
    const { client, codeVerifier, authorizeParams } = await registerAndAuthorize(service, oauth);

    expect(authorizeParams.clientName).toBe('Test Client');

    const code = await oauth.issueCode(authorizeParams, FAKE_USER.id);
    const tokens = await oauth.exchangeCode({
      code,
      codeVerifier,
      redirectUri: client.redirect_uris[0],
      clientId: client.client_id,
    });
    expect(tokens.accessToken).toEqual(expect.any(String));

    const introspected = await service.introspect(tokens.accessToken, 'test-introspect-key');
    expect(introspected).toEqual({ active: true, sub: FAKE_USER.id, email: FAKE_USER.email });
  });

  it('tells a newly registered client that refresh tokens are allowed', async () => {
    const { service } = makeService();
    const client = await service.registerClient({ redirect_uris: ['http://127.0.0.1:9999/callback'] });

    expect(client.grant_types).toEqual(['authorization_code', 'refresh_token']);
  });

  it('rejects a replayed authorization code', async () => {
    const { service, oauth } = makeService();
    const { client, codeVerifier, authorizeParams } = await registerAndAuthorize(service, oauth);
    const code = await oauth.issueCode(authorizeParams, FAKE_USER.id);

    const exchange = () =>
      oauth.exchangeCode({ code, codeVerifier, redirectUri: client.redirect_uris[0], clientId: client.client_id });

    await exchange();
    await expect(exchange()).rejects.toThrow(/invalid, expired, or already used/);
  });

  it('rejects a code exchange with the wrong PKCE verifier', async () => {
    const { service, oauth } = makeService();
    const { client, authorizeParams } = await registerAndAuthorize(service, oauth);
    const code = await oauth.issueCode(authorizeParams, FAKE_USER.id);

    await expect(
      oauth.exchangeCode({
        code,
        codeVerifier: 'not-the-right-verifier',
        redirectUri: client.redirect_uris[0],
        clientId: client.client_id,
      }),
    ).rejects.toThrow(/code_verifier does not match/);
  });

  it('renews a session from its refresh token, and the new token introspects as active', async () => {
    const { service, oauth } = makeService();
    const { client, codeVerifier, authorizeParams } = await registerAndAuthorize(service, oauth);
    const code = await oauth.issueCode(authorizeParams, FAKE_USER.id);
    const first = await oauth.exchangeCode({ code, codeVerifier, redirectUri: client.redirect_uris[0], clientId: client.client_id });

    const renewed = await oauth.refresh(first.refreshToken);

    expect(renewed.accessToken).toBeTruthy();
    expect(renewed.expiresIn).toBeGreaterThan(0);
    expect(await service.introspect(renewed.accessToken, 'test-introspect-key')).toMatchObject({ active: true, sub: FAKE_USER.id });
  });

  it('rejects a refresh with a missing or invalid refresh token', async () => {
    const { oauth } = makeService();
    await expect(oauth.refresh(undefined)).rejects.toThrow('refresh_token is required');
    await expect(oauth.refresh('not-a-token')).rejects.toThrow('Invalid or expired refresh token');
  });

  it('rejects introspection with the wrong shared key', async () => {
    const { service, oauth } = makeService();
    const { client, codeVerifier, authorizeParams } = await registerAndAuthorize(service, oauth);
    const code = await oauth.issueCode(authorizeParams, FAKE_USER.id);
    const tokens = await oauth.exchangeCode({
      code,
      codeVerifier,
      redirectUri: client.redirect_uris[0],
      clientId: client.client_id,
    });

    await expect(service.introspect(tokens.accessToken, 'wrong-key')).rejects.toThrow(/Invalid introspection key/);
  });

  it('rejects an unregistered client_id at /authorize', async () => {
    const { oauth } = makeService();

    await expect(
      oauth.validateAuthorizeParams({
        response_type: 'code',
        client_id: 'never-registered',
        redirect_uri: 'http://127.0.0.1:9999/callback',
        code_challenge: 'x',
        code_challenge_method: 'S256',
        resource: 'http://localhost:3101/mcp',
      }),
    ).rejects.toThrow(/Unknown client_id/);
  });

  it("rejects a redirect_uri that wasn't registered for the client", async () => {
    const { service, oauth } = makeService();
    const client = await service.registerClient({ redirect_uris: ['http://127.0.0.1:9999/callback'] });

    await expect(
      oauth.validateAuthorizeParams({
        response_type: 'code',
        client_id: client.client_id,
        redirect_uri: 'http://evil.example/callback',
        code_challenge: 'x',
        code_challenge_method: 'S256',
        resource: 'http://localhost:3101/mcp',
      }),
    ).rejects.toThrow(/redirect_uri is not registered/);
  });
});
