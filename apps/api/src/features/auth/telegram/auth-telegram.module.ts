import { AuthModule } from '@/features/auth/core/auth.module';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthTelegramController } from './auth-telegram.controller';
import { AuthTelegramService } from './auth-telegram.service';

@Module({
  imports: [ConfigModule, AuthModule],
  providers: [AuthTelegramService],
  controllers: [AuthTelegramController],
})
export class AuthTelegramModule {}
