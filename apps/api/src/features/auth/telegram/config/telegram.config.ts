import validateConfig from '@/common/utils/validate-config';
import { registerAs } from '@nestjs/config';
import { IsOptional, IsString } from 'class-validator';
import { TelegramConfig } from './telegram-config.type';

class EnvironmentVariablesValidator {
  @IsString()
  @IsOptional()
  TELEGRAM_BOT_TOKEN: string;
}

export default registerAs<TelegramConfig>('telegram', () => {
  validateConfig(process.env, EnvironmentVariablesValidator);

  return {
    // The Sandworm bot's token from BotFather: it signs the bot's Telegram sign-ins
    botToken: process.env.TELEGRAM_BOT_TOKEN,
  };
});
