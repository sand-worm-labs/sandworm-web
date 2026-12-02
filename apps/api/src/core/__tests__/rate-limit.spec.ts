import type { FastifyRequest } from 'fastify';
import { bucketOf, rateLimitKey, rateLimitMax } from '../rate-limit';

const post = (url: string) =>
  ({
    method: 'POST',
    url,
    ip: '1.2.3.4',
    cookies: {},
  }) as unknown as FastifyRequest;

describe('rate limit', () => {
  it('counts the app sign-in with the tight sign-in budget, per IP', () => {
    const request = post('/api/v1/auth/app/token');
    expect(bucketOf(request)).toBe('auth');
    expect(rateLimitMax(request)).toBe(10);
    expect(rateLimitKey(request)).toBe('auth:ip:1.2.3.4');
  });
});
