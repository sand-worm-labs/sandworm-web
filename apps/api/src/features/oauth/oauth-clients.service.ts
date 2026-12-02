import { AllConfigType } from '@/config/config.type';
import { RedisService } from '@/infrastructure/redis/redis.service';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

// Who may ask to sign a person in here. A client registered through POST /oauth/register (RFC 7591) is stored durably, with no TTL: it
// registers once and reuses its client_id on every later login, as it would with a real IdP.
export type OauthClient = {
  clientId: string;
  clientName?: string;
  redirectUris: string[];
  // The one resource this client's tokens are for. A client with none is not tied to one.
  resource?: string;
};

// Kept as it was when this lived in mcp-oauth, so clients registered before the move still resolve
const CLIENT_PREFIX = 'mcp-oauth:client:';

type StoredClient = Pick<
  OauthClient,
  'clientId' | 'clientName' | 'redirectUris'
>;

@Injectable()
export class OauthClientsService {
  constructor(
    private readonly configService: ConfigService<AllConfigType>,
    private readonly redis: RedisService,
  ) {}

  async save(client: StoredClient): Promise<void> {
    await this.redis.set(
      CLIENT_PREFIX + client.clientId,
      JSON.stringify(client),
    );
  }

  async find(clientId: string): Promise<OauthClient | null> {
    const raw = await this.redis.get(CLIENT_PREFIX + clientId);
    if (!raw) return null;

    // Every client that registers itself is an MCP client, so its tokens are for the MCP server
    const { resource } = this.configService.getOrThrow('mcpOauth', {
      infer: true,
    });
    return { ...(JSON.parse(raw) as StoredClient), resource };
  }
}
