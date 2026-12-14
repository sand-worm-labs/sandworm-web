import { Controller, Get, Req, Res, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '@sandworm/nest-common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { NoAudit } from '@/features/audit/audit.decorators';
import type { AllConfigType } from '@/config/config.type';
import { PASS_HEADER, readPass } from './coingecko.pass';
import { CoinGeckoService } from './coingecko.service';

type Request = FastifyRequest<{ Params: { '*': string }; Querystring: Record<string, string> }> & {
  user?: { id?: string };
};

// Public to the guard because a cloud kernel has a pass and no session; a caller with neither is refused here.
@ApiExcludeController()
@Controller({ path: 'coingecko', version: '1' })
export class CoinGeckoController {
  constructor(
    private readonly coingecko: CoinGeckoService,
    private readonly config: ConfigService<AllConfigType>,
  ) {}

  @Public()
  @NoAudit()
  @Get('*')
  async get(@Req() request: Request, @Res() reply: FastifyReply) {
    const caller = request.user?.id ?? this.workspaceOfPass(request);
    if (!caller) throw new UnauthorizedException('Sign in to read market data');

    const { status, body } = await this.coingecko.get(request.params['*'], request.query, caller);
    return reply.status(status).header('content-type', 'application/json').send(body);
  }

  private workspaceOfPass(request: Request): string | null {
    const pass = request.headers[PASS_HEADER];
    if (typeof pass !== 'string') return null;
    return readPass(pass, this.config.getOrThrow('auth', { infer: true }).secret!);
  }
}
