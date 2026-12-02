import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiPublic } from '@sandworm/api/decorators/http.decorators';
import type { FastifyRequest } from 'fastify';
import { AppTokenService } from './app-token.service';
import { AppTokenDto } from './dto/app-token.dto';

@ApiTags('Auth')
@Controller({
  path: 'auth/app',
  version: '1',
})
export class AppTokenController {
  constructor(private readonly appToken: AppTokenService) {}

  @ApiPublic({
    summary:
      "For one of our own server-side apps: sign a person in with the Dynamic token they signed in with there, and get the person's tokens. No browser.",
  })
  @Post('token')
  @HttpCode(200)
  async token(
    @Body() { clientId, clientSecret, dynamicToken }: AppTokenDto,
    @Req() { ip }: FastifyRequest,
  ) {
    const {
      user,
      accessToken,
      refreshToken,
      accessTokenExpires,
      refreshTokenExpires,
    } = await this.appToken.signIn({
      clientId,
      clientSecret,
      dynamicToken,
      ip,
    });

    return {
      userId: user.id,
      accessToken,
      refreshToken,
      accessTokenExpires,
      refreshTokenExpires,
    };
  }
}
