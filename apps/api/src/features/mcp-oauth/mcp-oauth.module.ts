import { AuthModule } from '@/features/auth/core/auth.module';
import { OauthModule } from '@/features/oauth/oauth.module';
import { Module } from '@nestjs/common';
import { McpOauthMetadataController } from './mcp-oauth-metadata.controller';
import { McpOauthController } from './mcp-oauth.controller';
import { McpOauthService } from './mcp-oauth.service';

@Module({
  imports: [AuthModule, OauthModule],
  controllers: [McpOauthController, McpOauthMetadataController],
  providers: [McpOauthService],
})
export class McpOauthModule {}
