import { HttpException, HttpStatus, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LRUCache } from 'lru-cache';
import type { AllConfigType } from '@/config/config.type';
import { freshnessOf } from './coingecko.endpoints';

const BASE_URL = 'https://pro-api.coingecko.com/api/v3';
const CALLS_PER_CALLER_PER_MINUTE = 60;
const CACHE_BYTES = 64 * 1024 * 1024;
const REFUSAL_SECONDS = 30;
const TIMEOUT_MS = 20_000;

export type Answer = { status: number; body: string };

// Every CoinGecko call goes through here with our key. An answer is shared by everyone who asks for the same thing
// while it is fresh, so a dashboard watched by many costs what one viewer would.
@Injectable()
export class CoinGeckoService {
  private readonly cache = new LRUCache<string, Answer>({
    maxSize: CACHE_BYTES,
    sizeCalculation: answer => answer.body.length + 1,
  });
  private readonly pending = new Map<string, Promise<Answer>>();
  private readonly calls = new Map<string, number>();
  private minute = 0;

  constructor(private readonly config: ConfigService<AllConfigType>) {}

  async get(path: string, query: Record<string, string>, caller: string): Promise<Answer> {
    const seconds = freshnessOf(path);
    if (seconds === null) throw new NotFoundException(`Not a CoinGecko endpoint we serve: ${path}`);

    const params = new URLSearchParams(Object.entries(query).filter(([name]) => !name.startsWith('x_cg')));
    params.sort();
    const key = `${path}?${params}`;

    const shared = this.cache.get(key) ?? this.pending.get(key);
    if (shared) return shared;

    const apiKey = this.config.get('coingecko.apiKey', { infer: true });
    if (!apiKey) throw new ServiceUnavailableException('CoinGecko is not set up on this server');
    this.count(caller);

    const request = this.fetch(key, apiKey, seconds).finally(() => this.pending.delete(key));
    this.pending.set(key, request);
    return request;
  }

  // Only calls that reach CoinGecko count: they are what costs credits
  private count(caller: string): void {
    const minute = Math.floor(Date.now() / 60_000);
    if (minute !== this.minute) {
      this.minute = minute;
      this.calls.clear();
    }

    const mine = this.calls.get(caller) ?? 0;
    const everyone = this.calls.get('*') ?? 0;
    const limit = this.config.getOrThrow('coingecko.maxPerMinute', { infer: true });
    if (mine >= CALLS_PER_CALLER_PER_MINUTE || everyone >= limit) {
      throw new HttpException('Too many CoinGecko calls this minute. Ask less often.', HttpStatus.TOO_MANY_REQUESTS);
    }
    this.calls.set(caller, mine + 1);
    this.calls.set('*', everyone + 1);
  }

  private async fetch(key: string, apiKey: string, seconds: number): Promise<Answer> {
    const response = await fetch(`${BASE_URL}/${key}`, {
      headers: { 'x-cg-pro-api-key': apiKey },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const answer = { status: response.status, body: await response.text() };

    // A refusal is remembered briefly too, so a live cell asking for a bad address can't drain the limit
    const isRefusal = response.status >= 400 && response.status < 500 && response.status !== 429;
    if (response.ok) this.cache.set(key, answer, { ttl: seconds * 1000 });
    if (isRefusal) this.cache.set(key, answer, { ttl: REFUSAL_SECONDS * 1000 });
    return answer;
  }
}
