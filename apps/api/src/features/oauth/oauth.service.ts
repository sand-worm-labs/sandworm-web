import { AuthService } from '@/features/auth/core/auth.service';
import { RedisService } from '@/infrastructure/redis/redis.service';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { constantTimeEquals } from './constant-time-equals';
import { OauthClientsService } from './oauth-clients.service';

// One authorize→token round trip. Stored in Redis (not Postgres) because a code is single-use and lives for minutes, not a durable record.
type PendingAuthorization = {
  userId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  resource: string;
  scope?: string;
};

export type TokenResponse = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
};

export type AuthorizeParams = {
  responseType: string;
  clientId: string;
  clientName?: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  resource: string;
  state?: string;
  scope?: string;
};

const CODE_TTL_SECONDS = 5 * 60;
// Kept as it was when this lived in mcp-oauth, so a code issued just before the move still works
const CODE_PREFIX = 'mcp-oauth:code:';

export const base64url = (input: Buffer) => input.toString('base64url');

// The authorization-code flow with PKCE, for every client of ours that signs a person in here (the MCP clients, and our own apps): the
// request is checked, the person approves on the consent page, a one-time code is issued, and the code is swapped for the same token pair a
// login here issues.
@Injectable()
export class OauthService {
  private readonly logger = new Logger(OauthService.name);

  constructor(
    private readonly redis: RedisService,
    private readonly clients: OauthClientsService,
    private readonly authService: AuthService,
  ) {}

  // Validates everything about the request that doesn't require the user to be logged in yet — client_id, redirect_uri and PKCE must all check
  // out *before* we show a login/consent screen, per the spec (an attacker shouldn't be able to get a real user to approve a bogus
  // redirect_uri).
  async validateAuthorizeParams(
    query: Record<string, unknown>,
  ): Promise<AuthorizeParams> {
    const responseType = String(query.response_type ?? '');
    const clientId = String(query.client_id ?? '');
    const redirectUri = String(query.redirect_uri ?? '');
    const codeChallenge = String(query.code_challenge ?? '');
    const codeChallengeMethod = String(query.code_challenge_method ?? '');
    const resource = String(query.resource ?? '');
    const state = query.state ? String(query.state) : undefined;
    const scope = query.scope ? String(query.scope) : undefined;

    if (responseType !== 'code')
      throw new BadRequestException('response_type must be "code"');

    const client = await this.clients.find(clientId);
    if (!client)
      throw new BadRequestException(
        'Unknown client_id — register it first via POST /oauth/register',
      );
    if (!client.redirectUris.includes(redirectUri))
      throw new BadRequestException(
        'redirect_uri is not registered for this client',
      );
    if (!codeChallenge)
      throw new BadRequestException('code_challenge is required (PKCE)');
    if (codeChallengeMethod !== 'S256')
      throw new BadRequestException('code_challenge_method must be "S256"');
    if (client.resource !== undefined && resource !== client.resource)
      throw new BadRequestException(
        "resource does not match this authorization server's MCP server",
      );

    return {
      responseType,
      clientId,
      clientName: client.clientName,
      redirectUri,
      codeChallenge,
      codeChallengeMethod,
      resource,
      state,
      scope,
    };
  }

  // Called once the user has approved the consent screen. Issues a one-time code the client will exchange for a real token.
  async issueCode(params: AuthorizeParams, userId: string): Promise<string> {
    const code = base64url(randomBytes(32));
    const pending: PendingAuthorization = {
      userId,
      clientId: params.clientId,
      redirectUri: params.redirectUri,
      codeChallenge: params.codeChallenge,
      resource: params.resource,
      scope: params.scope,
    };

    await this.redis.set(
      CODE_PREFIX + code,
      JSON.stringify(pending),
      CODE_TTL_SECONDS,
    );
    return code;
  }

  // Exchanges a code for the same access/refresh token pair the web app's own login issues (AuthService.issueTokenPair)
  async exchangeCode(params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
    clientId: string;
    clientSecret?: string;
    ip?: string;
  }): Promise<TokenResponse> {
    // An app's secret is checked first, so someone holding only a stolen code can't use it up by trying
    const secretNumber = await this.checkAppSecret(params);

    const key = CODE_PREFIX + params.code;
    const raw = await this.redis.get(key);
    if (!raw)
      throw new BadRequestException(
        'Authorization code is invalid, expired, or already used',
      );
    // One-time use: delete immediately so a replayed code always fails, even if the rest of validation below also fails on this first attempt.
    await this.redis.del(key);

    const pending = JSON.parse(raw) as PendingAuthorization;

    if (pending.clientId !== params.clientId)
      throw new BadRequestException(
        'client_id does not match the one used to request this code',
      );
    if (pending.redirectUri !== params.redirectUri)
      throw new BadRequestException(
        'redirect_uri does not match the one used to request this code',
      );
    if (!this.verifyPkce(params.codeVerifier, pending.codeChallenge))
      throw new BadRequestException(
        'code_verifier does not match code_challenge',
      );

    // Only one of our own apps (one with a secret) is named in its tokens
    const tokens = await this.authService.issueTokenPair(pending.userId, secretNumber !== undefined ? params.clientId : undefined);
    if (secretNumber !== undefined)
      this.logger.log(
        `App signed a person in: app=${params.clientId} user=${pending.userId} ip=${params.ip} secret=${secretNumber}`,
      );
    return this.toTokenResponse(tokens);
  }

  // Lets a client renew its session without sending the user back through /authorize, using the same refresh logic as the web app. An app
  // that says who it is has to show its secret too.
  async refresh(
    refreshToken: string | undefined,
    app?: { clientId?: string; clientSecret?: string; ip?: string },
  ): Promise<TokenResponse> {
    if (!refreshToken)
      throw new BadRequestException('refresh_token is required');
    if (app?.clientId)
      await this.checkAppSecret({ ...app, clientId: app.clientId });
    return this.toTokenResponse(
      await this.authService.refreshTokens(refreshToken),
    );
  }

  // For one of our own apps (a client with secrets): its secret must be right. Undefined for any other client, which has none to show.
  private async checkAppSecret(params: {
    clientId: string;
    clientSecret?: string;
    ip?: string;
  }): Promise<number | undefined> {
    const client = await this.clients.find(params.clientId);
    if (!client?.secrets) return undefined;

    try {
      return this.clients.checkSecret(client, params.clientSecret ?? '');
    } catch (error) {
      this.logger.warn(
        `App token refused: app=${params.clientId} ip=${params.ip} reason=secret`,
      );
      throw error;
    }
  }

  private toTokenResponse(
    tokens: Awaited<ReturnType<AuthService['issueTokenPair']>>,
  ): TokenResponse {
    const expiresIn = Math.max(
      0,
      Math.floor((tokens.accessTokenExpires.getTime() - Date.now()) / 1000),
    );
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn,
    };
  }

  private verifyPkce(codeVerifier: string, codeChallenge: string): boolean {
    if (!codeVerifier) return false;
    const computed = base64url(
      createHash('sha256').update(codeVerifier).digest(),
    );
    return constantTimeEquals(computed, codeChallenge);
  }
}
