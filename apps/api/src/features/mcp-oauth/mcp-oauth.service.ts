import { AllConfigType } from '@/config/config.type';
import { AuthService } from '@/features/auth/core/auth.service';
import { OauthClientsService } from '@/features/oauth/oauth-clients.service';
import { constantTimeEquals } from '@/features/oauth/constant-time-equals';
import { base64url } from '@/features/oauth/oauth.service';
import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';

type RegisteredClientResponse = {
  client_id: string;
  redirect_uris: string[];
  client_name?: string;
  token_endpoint_auth_method: 'none';
  grant_types: string[];
  response_types: string[];
};

// What only the MCP clients need on top of the shared OAuth server (features/oauth): registering themselves, and apps/mcp checking a token.
@Injectable()
export class McpOauthService {
  private readonly logger = new Logger(McpOauthService.name);

  constructor(
    private readonly configService: ConfigService<AllConfigType>,
    private readonly clients: OauthClientsService,
    private readonly authService: AuthService,
  ) {}

  // RFC 7591 Dynamic Client Registration: any MCP client can call this once
  // to get its own client_id, instead of us hand-registering every client
  // (Claude, Codex, Cursor, ...) up front. redirect_uris is the only thing
  // we actually rely on later (checked against on every /authorize call).
  async registerClient(body: {
    redirect_uris?: unknown;
    client_name?: unknown;
  }): Promise<RegisteredClientResponse> {
    const redirectUris = Array.isArray(body.redirect_uris)
      ? body.redirect_uris.map(String)
      : [];
    if (redirectUris.length === 0) {
      throw new BadRequestException(
        'redirect_uris is required and must be a non-empty array',
      );
    }
    for (const uri of redirectUris) {
      try {
        new URL(uri);
      } catch {
        throw new BadRequestException(
          `redirect_uris contains an invalid URI: ${uri}`,
        );
      }
    }

    const clientId = base64url(randomBytes(16));
    const clientName = body.client_name ? String(body.client_name) : undefined;
    await this.clients.save({ clientId, redirectUris, clientName });
    this.logger.log(
      `Registered MCP OAuth client ${clientId} (${clientName ?? 'unnamed'})`,
    );

    // token_endpoint_auth_method 'none': MCP clients are public clients that
    // prove themselves with PKCE, not a client_secret (OAuth 2.1 guidance
    // for clients that can't keep a secret confidential).
    return {
      client_id: clientId,
      redirect_uris: redirectUris,
      client_name: clientName,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    };
  }

  // apps/mcp calls this per request (it holds no JWT-verification secret of
  // its own) to find out whether a bearer token is a valid, current Sandworm
  // session and who it belongs to.
  async introspect(
    token: string,
    presentedKey: string,
  ): Promise<{ active: boolean; sub?: string; email?: string }> {
    const config = this.configService.getOrThrow('mcpOauth', { infer: true });
    if (!constantTimeEquals(presentedKey, config.introspectKey)) {
      throw new BadRequestException('Invalid introspection key');
    }

    const session = await this.authService.validateTokenAndGetUser(token);
    if (!session) return { active: false };
    return { active: true, sub: session.id, email: session.user.email };
  }
}
