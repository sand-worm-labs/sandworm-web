import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChatEntity, DocumentEntity, MessageEntity, WorkspaceEntity, VoteEntity, UserWorkspaceEntity } from '@sandworm/postgresql-typeorm';
import { AuthModule } from '@/features/auth/core/auth.module';
import { AuthGraphqlModule } from '@/features/auth/graphql/auth-graphql.module';
import { ChatResolver } from './resolver/chat.resolver';
import { MessageResolver } from "./resolver/message.resolver";
import { ChatService } from './chat.service';
import { McpChatLogService } from './mcp-chat-log.service';
import { ConfigModule } from '@nestjs/config';
import aiServiceConfig from '@/infrastructure/ai/config/ai-service.config';
import { HttpModule } from '@nestjs/axios';
import { WorkspaceModule } from '../workspace/workspace.module';
import { AiExecutionModule } from '../ai-execution/ai-execution.module';
import { ChatController } from './chat.controller';
import { DataSourcesModule } from '@/infrastructure/datasource/datasource.module';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { OpenRouterModule } from '@/infrastructure/openrouter/openrouter.module';

@Module({
  imports: [
    ConfigModule.forFeature(aiServiceConfig),
    TypeOrmModule.forFeature([ChatEntity, MessageEntity, WorkspaceEntity, DocumentEntity, VoteEntity, UserWorkspaceEntity]),
    HttpModule,
    AuthGraphqlModule,
    AuthModule,
    WorkspaceModule,
    DataSourcesModule,
    EventEmitterModule,
    forwardRef(() => AiExecutionModule),
    forwardRef(() => OpenRouterModule),
  ],
  controllers: [ChatController],
  providers: [ChatResolver,MessageResolver,ChatService,McpChatLogService],
  exports: [ChatService],
})
export class ChatModule {}
