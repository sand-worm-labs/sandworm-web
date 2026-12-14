import { VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { CoinGeckoController } from '../coingecko.controller';
import { issuePass, PASS_HEADER } from '../coingecko.pass';
import { CoinGeckoService } from '../coingecko.service';

// The route as the app mounts it: a path of any depth, and a pass or a session to use it
describe('GET /api/v1/coingecko/*', () => {
  let app: NestFastifyApplication;
  const get = jest.fn().mockResolvedValue({ status: 200, body: '{"data":[]}' });
  const url = '/api/v1/coingecko/onchain/networks/solana/trending_pools?page=2';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [CoinGeckoController],
      providers: [
        { provide: CoinGeckoService, useValue: { get } },
        { provide: ConfigService, useValue: { getOrThrow: () => ({ secret: 'secret' }) } },
      ],
    }).compile();

    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.enableVersioning({ type: VersioningType.URI });
    app.setGlobalPrefix('api');
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  afterAll(() => app.close());

  it('passes the path and query on for a kernel with a pass', async () => {
    const response = await app.inject({ url, headers: { [PASS_HEADER]: issuePass('ws-1', 'secret') } });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ data: [] });
    expect(get).toHaveBeenCalledWith('onchain/networks/solana/trending_pools', { page: '2' }, 'ws-1');
  });

  it('refuses a caller with neither a session nor a pass', async () => {
    const response = await app.inject({ url });
    expect(response.statusCode).toBe(401);
  });
});
