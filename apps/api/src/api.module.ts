import { Module } from '@nestjs/common';
import { AuthGraphqlModule } from '@/features/auth/graphql/auth-graphql.module';
import { ProfileModule } from '@/features/profile/profile.module';
import { TagModule } from '@/features/tag/tag.module';
import { ShowcaseModule } from '@/features/showcase/showcase.module';
import { ToolModule } from '@/features/tool/tool.module';
import { UserModule } from '@/features/user/user.module';
import { WorkspaceModule } from '@/features/workspace/workspace.module';
import { DocumentModule } from '@/features/document/document.module';
import { CommentModule } from '@/features/collaboration/comment/comment.module';
import { EnvironmentModule } from '@/features/environment/environment.module';
import { FileModule } from '@/features/file/file.module';
import { AuthModule } from '@/features/auth/core/auth.module';
import { AuthDynamicModule } from '@/features/auth/dynamic/auth-dynamic.module';
import { AuthTelegramModule } from '@/features/auth/telegram/auth-telegram.module';
import { AuthGoogleModule } from '@/features/auth/google/auth-google.module';
import { MailModule } from '@/infrastructure/mail/mail.module';
import { MailerModule } from '@/infrastructure/mailer/mailer.module';
import { AuthGithubModule } from '@/features/auth/github/auth-github.module';
import { ScheduleModule } from '@/features/schedule/schedule.module';
import { ComputeModule } from '@/features/compute/compute.module';
import { CoinGeckoModule } from '@/features/coingecko/coingecko.module';
import { SearchModule } from '@/features/search/search.module';
import { JupyterModule } from './infrastructure/jupyter/jupyter.module';
import { WebsocketModule } from './infrastructure/websocket/websocket.module';
import { YjsModule } from './features/collaboration/yjs/yjs.module';
import { DataSourcesModule } from './infrastructure/datasource/datasource.module';
import { OpenRouterModule } from './infrastructure/openrouter/openrouter.module';
import { ChatModule } from '@/features/chat/chat.module';
import { AiExecutionModule } from './features/ai-execution/ai-execution.module';
import { AuditModule } from './features/audit/audit.module';
import { NotebookBlocksModule } from './features/notebook-blocks/notebook-blocks.module';
import { McpOauthModule } from './features/mcp-oauth/mcp-oauth.module';

@Module({
    imports: [
        AiExecutionModule,
        
        AuditModule,

        // User & Profile
        UserModule,
        ProfileModule,

        // Auth
        AuthModule,
        AuthGraphqlModule,
        AuthGoogleModule,
        AuthDynamicModule,
        AuthTelegramModule,
        AuthGithubModule,
        McpOauthModule,

        // Infrastructure
        MailModule,
        MailerModule,
        JupyterModule,
        DataSourcesModule,
        OpenRouterModule,

        // Features
        ChatModule,
        WorkspaceModule,
        DocumentModule,
        CommentModule,
        EnvironmentModule,
        FileModule,
        TagModule,
        ShowcaseModule,
        ToolModule,
        ScheduleModule,
        ComputeModule,
        SearchModule,

        // Websocket
        WebsocketModule,

        // Yjs
        YjsModule,

        // Notebook content
        NotebookBlocksModule,

        // Market data for notebooks
        CoinGeckoModule,
    ],
})
export class ApiModule { }