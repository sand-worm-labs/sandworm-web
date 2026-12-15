import { AuthProvidersEnum } from '@/common/enums/auth-providers.enum';
import { AuthService } from '@/features/auth/core/auth.service';
import { LoginResponseDto } from '@/features/auth/core/dto/login-response.dto';
import { setTokenCookies } from '@/features/auth/core/utils/cookie';
import { Body, Controller, Post, Res, SerializeOptions } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiPublic } from '@sandworm/api/decorators/http.decorators';
import type { FastifyReply as FastifyReplyType } from 'fastify';
import { AuthTelegramService } from './auth-telegram.service';
import { AuthTelegramLoginDto } from './dto/auth-telegram-login.dto';

@ApiTags('Auth')
@Controller({
  path: 'auth/telegram',
  version: '1',
})
export class AuthTelegramController {
  constructor(
    private readonly authService: AuthService,
    private readonly authTelegramService: AuthTelegramService,
  ) {}

  @SerializeOptions({
    groups: ['me'],
  })
  @ApiPublic({
    summary: 'Login or sign up with Telegram, from the Sandworm bot. No password; an email in it is merged as for Google or GitHub.',
    type: LoginResponseDto,
  })
  @Post('login')
  async login(
    @Body() loginDto: AuthTelegramLoginDto,
    @Res({ passthrough: true }) response: FastifyReplyType,
  ): Promise<LoginResponseDto> {
    const profile = this.authTelegramService.getProfile(loginDto);
    const { user, roles } = await this.authService.validateSocialLogin(AuthProvidersEnum.telegram, profile);
    setTokenCookies(response, await this.authService.issueTokenPair(user.id));
    return { user, roles };
  }
}
