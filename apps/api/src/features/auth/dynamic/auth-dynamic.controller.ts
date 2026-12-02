import { AuthService } from '@/features/auth/core/auth.service';
import { LoginResponseDto } from '@/features/auth/core/dto/login-response.dto';
import { setTokenCookies } from '@/features/auth/core/utils/cookie';
import { Body, Controller, Post, Res, SerializeOptions } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiPublic } from '@sandworm/api/decorators/http.decorators';
import type { FastifyReply as FastifyReplyType } from 'fastify';
import { AuthDynamicLoginDto } from './dto/auth-dynamic-login.dto';
import { DynamicSignInService } from './dynamic-sign-in.service';

@ApiTags('Auth')
@Controller({
  path: 'auth/dynamic',
  version: '1',
})
export class AuthDynamicController {
  constructor(
    private readonly authService: AuthService,
    private readonly dynamicSignIn: DynamicSignInService,
  ) {}

  @SerializeOptions({
    groups: ['me'],
  })
  @ApiPublic({
    summary:
      'Login or sign up with Dynamic (a wallet, or an email that comes with one). No password.',
    type: LoginResponseDto,
  })
  @Post('login')
  async login(
    @Body() loginDto: AuthDynamicLoginDto,
    @Res({ passthrough: true }) response: FastifyReplyType,
  ): Promise<LoginResponseDto> {
    const { user, roles } = await this.dynamicSignIn.signIn(loginDto.token);

    const {
      accessToken,
      refreshToken,
      accessTokenExpires,
      refreshTokenExpires,
    } = await this.authService.issueTokenPair(user.id);
    setTokenCookies(response, {
      accessToken,
      refreshToken,
      accessTokenExpires,
      refreshTokenExpires,
    });

    return { user, roles };
  }
}
