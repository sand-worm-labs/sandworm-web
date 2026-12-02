import { Body, Controller, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { ApiPublic } from '@sandworm/api/decorators/http.decorators';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { McpOauthService } from './mcp-oauth.service';

// What only the MCP clients need on top of the shared OAuth server (oauth): registering themselves, and apps/mcp checking a bearer token.
@ApiExcludeController()
@Controller('oauth')
export class McpOauthController {
  constructor(private readonly mcpOauth: McpOauthService) {}

  @Post('register')
  @ApiPublic({
    summary:
      'RFC 7591 Dynamic Client Registration — any MCP client can call this to get a client_id',
  })
  async register(
    @Body() body: { redirect_uris?: unknown; client_name?: unknown },
    @Res() reply: FastifyReply,
  ): Promise<void> {
    try {
      const client = await this.mcpOauth.registerClient(body);
      reply.status(HttpStatus.CREATED).send(client);
    } catch (err) {
      reply.status(HttpStatus.BAD_REQUEST).send({
        error: 'invalid_client_metadata',
        error_description: (err as Error).message,
      });
    }
  }

  @Post('introspect')
  @ApiPublic({ summary: "Validate a bearer token on apps/mcp's behalf" })
  async introspect(
    @Body() body: { token: string },
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const presentedKey = req.headers['x-introspect-key'];
    try {
      const result = await this.mcpOauth.introspect(
        body.token,
        typeof presentedKey === 'string' ? presentedKey : '',
      );
      reply.send(result);
    } catch (err) {
      reply
        .status(HttpStatus.BAD_REQUEST)
        .send({ error: (err as Error).message });
    }
  }
}
