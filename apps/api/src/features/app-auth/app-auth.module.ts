import { AuthModule } from '@/features/auth/core/auth.module';
import { AuthDynamicModule } from '@/features/auth/dynamic/auth-dynamic.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppTokenController } from './app-token.controller';
import { AppTokenService } from './app-token.service';

@Module({
  imports: [ConfigModule, AuthModule, AuthDynamicModule],
  controllers: [AppTokenController],
  providers: [AppTokenService],
})
export class AppAuthModule {}
