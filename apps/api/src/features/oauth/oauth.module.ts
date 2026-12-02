import { AuthModule } from '@/features/auth/core/auth.module';
import { WorkspaceModule } from '@/features/workspace/workspace.module';
import { Module } from '@nestjs/common';
import { OauthClientsService } from './oauth-clients.service';
import { OauthController } from './oauth.controller';
import { OauthService } from './oauth.service';

@Module({
  imports: [AuthModule, WorkspaceModule],
  controllers: [OauthController],
  providers: [OauthService, OauthClientsService],
  exports: [OauthService, OauthClientsService],
})
export class OauthModule {}
