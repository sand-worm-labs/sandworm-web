import validateConfig from '@/common/utils/validate-config';
import { registerAs } from '@nestjs/config';
import { IsOptional, IsString } from 'class-validator';
import { AppAuthConfig } from './app-auth-config.type';

class EnvironmentVariablesValidator {
  @IsOptional()
  @IsString()
  APP_AUTH_CLIENT_ID?: string;

  @IsOptional()
  @IsString()
  APP_AUTH_CLIENT_SECRET?: string;

  @IsOptional()
  @IsString()
  APP_AUTH_CLIENT_SECRET_NEXT?: string;
}

export default registerAs<AppAuthConfig>('appAuth', () => {
  validateConfig(process.env, EnvironmentVariablesValidator);

  return {
    clientId: process.env.APP_AUTH_CLIENT_ID || undefined,
    clientSecret: process.env.APP_AUTH_CLIENT_SECRET || undefined,
    nextClientSecret: process.env.APP_AUTH_CLIENT_SECRET_NEXT || undefined,
  };
});
