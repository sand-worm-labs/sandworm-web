import {
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, createHmac } from 'node:crypto';
import { AuthTelegramService } from '../auth-telegram.service';
import { AuthTelegramLoginDto } from '../dto/auth-telegram-login.dto';

const BOT_TOKEN = '123456:test-token';
const service = (botToken?: string) =>
  new AuthTelegramService({
    getOrThrow: () => ({ botToken }),
  } as unknown as ConfigService<any>);

// Signed the way Telegram's docs say: sorted key=value lines, HMAC keyed by the token's SHA-256
const signed = (fields: Omit<AuthTelegramLoginDto, 'hash'>, token = BOT_TOKEN) => {
  const checked = Object.entries(fields)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');
  const secret = createHash('sha256').update(token).digest();
  return { ...fields, hash: createHmac('sha256', secret).update(checked).digest('hex') };
};
const now = () => Math.floor(Date.now() / 1000);
const person = () => ({ id: 42, first_name: 'Ada', username: 'ada', auth_date: now() });

describe('AuthTelegramService', () => {
  it('is unavailable until the bot token is set', () => {
    expect(() => service().getProfile(signed(person()))).toThrow(ServiceUnavailableException);
  });

  it('reads the person from a good sign-in', () => {
    const login = signed({ ...person(), last_name: 'L', photo_url: 'https://t.me/i/userpic/a.jpg' });
    expect(service(BOT_TOKEN).getProfile(login)).toEqual({
      id: '42',
      firstName: 'Ada',
      lastName: 'L',
      avatar: 'https://t.me/i/userpic/a.jpg',
    });
  });

  it('takes a sign-in with only the id, as the bot sends when it signs someone in again', () => {
    expect(service(BOT_TOKEN).getProfile(signed({ id: 42, auth_date: now() }))).toMatchObject({ id: '42' });
  });

  it('passes on a signed email, so the account with it is the one signed in to', () => {
    const login = signed({ ...person(), email: 'ada@example.com' });
    expect(service(BOT_TOKEN).getProfile(login)).toMatchObject({ id: '42', email: 'ada@example.com' });
  });

  it('refuses an email added after signing', () => {
    const login = { ...signed(person()), email: 'someone@else.com' };
    expect(() => service(BOT_TOKEN).getProfile(login)).toThrow(UnprocessableEntityException);
  });

  it('refuses a sign-in signed with another bot', () => {
    expect(() => service(BOT_TOKEN).getProfile(signed(person(), '999:other'))).toThrow(UnprocessableEntityException);
  });

  it('refuses a changed field', () => {
    const login = { ...signed(person()), id: 43 };
    expect(() => service(BOT_TOKEN).getProfile(login)).toThrow(UnprocessableEntityException);
  });

  it('refuses a sign-in older than a day', () => {
    const login = signed({ ...person(), auth_date: now() - 2 * 24 * 60 * 60 });
    expect(() => service(BOT_TOKEN).getProfile(login)).toThrow(UnprocessableEntityException);
  });
});
