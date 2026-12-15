import { AllConfigType } from '@/core/config/config.type';
import { SocialInterface } from '@/features/social/interface/social.interface';
import {
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { AuthTelegramLoginDto } from './dto/auth-telegram-login.dto';

// A sign-in older than this is refused, so a copied one cannot be used for long
const MAX_AGE_SECONDS = 24 * 60 * 60;
// Telegram's clock and ours may differ a little
const CLOCK_SKEW_SECONDS = 60;

@Injectable()
export class AuthTelegramService {
  constructor(private configService: ConfigService<AllConfigType>) {}

  // Signed with the bot's token the way Telegram signs its login widget (https://core.telegram.org/widgets/login#checking-authorization),
  // so only the Sandworm bot (or Telegram) can vouch for a person, email included.
  getProfile(login: AuthTelegramLoginDto): SocialInterface {
    const { botToken } = this.configService.getOrThrow('telegram', { infer: true });
    if (!botToken)
      throw new ServiceUnavailableException('Sign-in with Telegram is not set up');

    const now = Math.floor(Date.now() / 1000);
    const fresh = login.auth_date > now - MAX_AGE_SECONDS && login.auth_date < now + CLOCK_SKEW_SECONDS;
    if (!fresh || !signedBy(botToken, login))
      throw new UnprocessableEntityException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        errors: { user: 'wrongToken' },
      });

    return {
      id: String(login.id),
      email: login.email,
      firstName: login.first_name,
      lastName: login.last_name,
      avatar: login.photo_url,
    };
  }
}

function signedBy(botToken: string, { hash, ...fields }: AuthTelegramLoginDto) {
  const checked = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
  const secret = createHash('sha256').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(checked).digest();
  return timingSafeEqual(expected, Buffer.from(hash, 'hex'));
}
