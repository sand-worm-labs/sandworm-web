import { UserService } from '@/features/user/user.service';
import { AllConfigType } from '@/config/config.type';
import { NullableType } from '@/common/types/nullable.type';
import { 
  ForbiddenException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ReferralCodeEntity, ReferralCodeUseEntity } from '@sandworm/postgresql-typeorm';
import { Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { verifyPassword } from '@sandworm/nest-common';
import ms from 'ms';
import { MailService } from '@/infrastructure/mail/mail.service';
import { SocialInterface } from '@/features/social/interface/social.interface';
import { UserResponse } from '@/features/user/model/http/user.model';
import { AuthProvidersEnum } from '@/common/enums/auth-providers.enum';
import { AuthEmailLoginDto } from './dto/auth-email-login.dto';
import { AuthRegisterLoginDto } from './dto/auth-register-login.dto';
import { AuthUpdateDto } from './dto/auth-update.dto';
import { LoginResponseDto } from './dto/login-response.dto';
import { JwtPayloadType } from './types/jwt-payload.type';
import { TokenPair } from './types/token.type';
import { Session } from './types/session.type';


@Injectable()
export class AuthService {
  constructor(
    private jwtService: JwtService,
    private usersService: UserService,
    private mailService: MailService,
    private configService: ConfigService<AllConfigType>,
    @InjectRepository(ReferralCodeEntity)
    private referralRepository: Repository<ReferralCodeEntity>,
    @InjectRepository(ReferralCodeUseEntity)
    private referralUseRepository: Repository<ReferralCodeUseEntity>,
  ) { }

  // Sign-up is open. A referral code still counts when it is valid: spend one use of it, atomically, so the referral is
  // recorded; a missing or spent code just records none.
  private async consumeReferralCode(code?: string): Promise<string | null> {
    const res = code
      ? await this.referralRepository
          .createQueryBuilder()
          .update()
          .set({ uses: () => 'uses + 1' })
          .where('code = :code AND uses < max_uses AND (expires_at IS NULL OR expires_at > now())', { code: code.trim() })
          .execute()
      : null;
    return res?.affected ? code!.trim() : null;
  }

  private async releaseReferralCode(code: string): Promise<void> {
    await this.referralRepository.decrement({ code }, 'uses', 1);
  }

  private async createGated<T extends { id: string }>(
    referralCode: string | undefined,
    create: () => Promise<T>,
  ): Promise<T> {
    const code = await this.consumeReferralCode(referralCode);
    try {
      const user = await create();
      if (code) await this.referralUseRepository.insert({ code, userId: user.id });
      return user;
    } catch (err) {
      if (code) await this.releaseReferralCode(code);
      throw err;
    }
  }

   async issueTokenPair(userId: string, app?: string): Promise<TokenPair> {
    const authConfig = this.configService.getOrThrow('auth', { infer: true });
    // `ver` ties the tokens to the user's tokenVersion: bumping it (password
    // reset, email change) revokes every token issued before.
    const user = await this.usersService.findById(userId);
    // `app` records which of our apps the tokens are for, and stays with them through refreshes
    const claims = { sub: userId, ver: user?.tokenVersion ?? 0, ...(app ? { app } : {}) };

    const accessExpiresIn= authConfig.expires || "15m";
    const refreshExpiresIn = authConfig.refreshExpires || "7d";  

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        claims,
        { secret: authConfig.secret, expiresIn: accessExpiresIn },
      ),
      this.jwtService.signAsync(
        claims,
        { secret: authConfig.refreshSecret, expiresIn: refreshExpiresIn },
      ),
    ]);

    const now = Date.now();
    return {
      accessToken,
      refreshToken,
      accessTokenExpires: new Date(now + ms(accessExpiresIn)),
      refreshTokenExpires: new Date(now + ms(refreshExpiresIn)),
    };
  }

  async validateLogin(loginDto: AuthEmailLoginDto): Promise<LoginResponseDto> {
    const user = await this.usersService.findByEmailWithPassword(
      loginDto.email,
    );


    if (!user) {
      throw new UnprocessableEntityException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        errors: {
          email: 'notFound',
        },
      });
    }
    if (user.provider !== AuthProvidersEnum.email) {
      throw new UnprocessableEntityException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        errors: {
          email: `needLoginViaProvider:${user.provider}`,
        },
      });
    }

    if (!user.password) {
      throw new UnprocessableEntityException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        errors: {
          password: 'incorrectPassword',
        },
      });
    }

    const isValidPassword = await verifyPassword(
      loginDto.password,
      user.password,
    );

    if (!isValidPassword) {
      throw new UnprocessableEntityException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        errors: {
          password: 'incorrectPassword',
        },
      });
    }

    delete user.password;

    const user_workspace = await this.usersService.getUserWorkspaceRoles(user.id);
    return {
      user,
      roles: user_workspace,
    };
  }

  async validateSocialLogin(
    authProvider: string,
    socialData: SocialInterface,
    referralCode?: string,
  ): Promise<LoginResponseDto> {
    let user: NullableType<UserResponse> = null;
    const socialEmail = socialData.email?.toLowerCase();
    let userByEmail: NullableType<UserResponse> = null;

    if (socialEmail) {
      userByEmail = await this.usersService.findByEmail(socialEmail);
    }

    if (socialData.id) {
      user = await this.usersService.findBySocialIdAndProvider({
        socialId: socialData.id,
        provider: authProvider,
      });
    }

    if (user) {
      if (socialEmail && !userByEmail) {
        user.email = socialEmail;
      }
      if (socialData.avatar && !user.avatar) {

        await this.usersService.update(user.id, { avater: socialData.avatar });
        user.avatar = socialData.avatar;
      }
      await this.usersService.update(user.id, user);
    } else if (userByEmail) {

      if (socialData.avatar && !userByEmail.avatar) {
        await this.usersService.update(userByEmail.id, {
          avater: socialData.avatar,
        });
        userByEmail.avatar = socialData.avatar;
      }
      user = userByEmail;
    } else if (socialData.id) {
      const create = () =>
        this.usersService.create({
          email: socialEmail ?? null,
          firstName: socialData.firstName ?? null,
          lastName: socialData.lastName ?? null,
          avater: socialData.avatar ?? null,
          socialId: socialData.id,
          provider: authProvider,
        });
      const created = await this.createGated(referralCode, create);
      user = created;

      user = await this.usersService.findById(user.id);
    }

    if (!user) {
      throw new UnprocessableEntityException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        errors: {
          user: 'userNotFound',
        },
      });
    }

    const user_workspace = await this.usersService.getUserWorkspaceRoles(user.id);

    return {
      user,
      roles: user_workspace,
    };
  }

  async register(dto: AuthRegisterLoginDto): Promise<void> {
    const { referralCode, ...rest } = dto;
    const user = await this.createGated(referralCode, () =>
      this.usersService.create({ ...rest, email: dto.email }),
    );

    const authConfig = this.configService.getOrThrow('auth', { infer: true });
    const hash = await this.jwtService.signAsync(
      {
        confirmEmailUserId: user.id,
      },
      {
        secret: authConfig.confirmEmailSecret,
        expiresIn: authConfig.confirmEmailExpires,
      },
    );

    await this.mailService.userSignUp({
      to: dto.email,
      data: {
        hash,
      },
    });
  }

  async confirmEmail(hash: string): Promise<void> {
    let userId: UserResponse['id'];

    const authConfig = this.configService.getOrThrow('auth', { infer: true });

    try {
      const jwtData = await this.jwtService.verifyAsync<{
        confirmEmailUserId: UserResponse['id'];
      }>(hash, {
        secret: authConfig.confirmEmailSecret,
      });

      userId = jwtData.confirmEmailUserId;
    } catch {
      throw new UnprocessableEntityException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        errors: {
          hash: `invalidHash`,
        },
      });
    }

    const user = await this.usersService.findById(userId);

    if (!user) {
      throw new NotFoundException({
        status: HttpStatus.NOT_FOUND,
        error: `notFound`,
      });
    }
    await this.usersService.update(user.id, user);
  }

  async confirmNewEmail(hash: string): Promise<void> {
    let userId: UserResponse['id'];
    let newEmail: UserResponse['email'];

    const authConfig = this.configService.getOrThrow('auth', { infer: true });

    try {
      const jwtData = await this.jwtService.verifyAsync<{
        confirmEmailUserId: UserResponse['id'];
        newEmail: UserResponse['email'];
      }>(hash, {
        secret: authConfig.confirmEmailSecret,
      });

      userId = jwtData.confirmEmailUserId;
      newEmail = jwtData.newEmail;
    } catch {
      throw new UnprocessableEntityException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        errors: {
          hash: `invalidHash`,
        },
      });
    }

    const user = await this.usersService.findById(userId);

    if (!user) {
      throw new NotFoundException({
        status: HttpStatus.NOT_FOUND,
        error: `notFound`,
      });
    }

    user.email = newEmail;
    await this.usersService.update(user.id, user);
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await this.usersService.findByEmail(email);

    if (!user) {
      throw new UnprocessableEntityException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        errors: {
          email: 'emailNotExists',
        },
      });
    }

    const authConfig = this.configService.getOrThrow('auth', { infer: true });
    const tokenExpiresIn = authConfig.forgotExpires;

    const tokenExpires = Date.now() + ms(tokenExpiresIn);

    const hash = await this.jwtService.signAsync(
      {
        forgotUserId: user.id,
        // A reset bumps tokenVersion, so each link works once.
        ver: user.tokenVersion ?? 0,
      },
      {
        secret: authConfig.forgotSecret,
        expiresIn: tokenExpiresIn,
      },
    );

    await this.mailService.forgotPassword({
      to: email,
      data: {
        hash,
        tokenExpires,
      },
    });
  }

  async resetPassword(hash: string, password: string): Promise<void> {
    let userId: UserResponse['id'];
    let linkVersion: number | undefined;

    const authConfig = this.configService.getOrThrow('auth', { infer: true });

    try {
      const jwtData = await this.jwtService.verifyAsync<{
        forgotUserId: UserResponse['id'];
        ver?: number;
      }>(hash, {
        secret: authConfig.forgotSecret,
      });

      userId = jwtData.forgotUserId;
      linkVersion = jwtData.ver;
    } catch {
      throw new UnprocessableEntityException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        errors: {
          hash: `invalidHash`,
        },
      });
    }

    const user = await this.usersService.findById(userId);

    if (!user) {
      throw new UnprocessableEntityException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        errors: {
          hash: `notFound`,
        },
      });
    }

    if (linkVersion === undefined || linkVersion !== (user.tokenVersion ?? 0)) {
      throw new UnprocessableEntityException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        errors: {
          hash: `invalidHash`,
        },
      });
    }

    user.password = password;
    user.tokenVersion = user.tokenVersion + 1;

    await this.usersService.update(user.id, user);
  }

  async me(
    userId: string,
  ): Promise<NullableType<UserResponse>> {
    return this.usersService.findById(userId);
  }

  async update(
    userId: string,
    userDto: AuthUpdateDto,
  ): Promise<NullableType<UserResponse>> {
    const currentUser = await this.usersService.findById(userId);

    if (!currentUser) {
      throw new UnprocessableEntityException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        errors: {
          user: 'userNotFound',
        },
      });
    }

    if (userDto.password) {
      if (!userDto.oldPassword) {
        throw new UnprocessableEntityException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          errors: {
            oldPassword: 'missingOldPassword',
          },
        });
      }

      if (!currentUser.password) {
        throw new UnprocessableEntityException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          errors: {
            oldPassword: 'incorrectOldPassword',
          },
        });
      }

      const isValidOldPassword = await verifyPassword(
        userDto.oldPassword,
        currentUser.password,
      );

      if (!isValidOldPassword) {
        throw new UnprocessableEntityException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          errors: {
            oldPassword: 'incorrectOldPassword',
          },
        });
      }

      // A new password signs out every other session.
      currentUser.tokenVersion = currentUser.tokenVersion + 1;
    }

    if (userDto.email && userDto.email !== currentUser.email) {
      const userByEmail = await this.usersService.findByEmail(userDto.email);

      if (userByEmail && userByEmail.id !== currentUser.id) {
        throw new UnprocessableEntityException({
          status: HttpStatus.UNPROCESSABLE_ENTITY,
          errors: {
            email: 'emailExists',
          },
        });
      }

      currentUser.tokenVersion = currentUser.tokenVersion + 1;
      const authConfig = this.configService.getOrThrow('auth', { infer: true });

      const hash = await this.jwtService.signAsync(
        {
          confirmEmailUserId: currentUser.id,
          newEmail: userDto.email,
        },
        {
          secret: authConfig.confirmEmailSecret,
          expiresIn: authConfig.confirmEmailExpires,
        },
      );

      await this.mailService.confirmNewEmail({
        to: userDto.email,
        data: {
          hash,
        },
      });
    }

    delete userDto.email;
    delete userDto.oldPassword;

    // Persist the tokenVersion bumps above; userDto alone would drop them.
    await this.usersService.update(userId, { ...userDto, tokenVersion: currentUser.tokenVersion });
    return this.usersService.findById(userId);
  }

   async refreshTokens(rawRefreshToken: string): Promise<TokenPair> {
    const authConfig = this.configService.getOrThrow('auth', { infer: true });

    let userId: string;
    let ver: number;
    let app: string | undefined;
    try {
      const payload = await this.jwtService.verifyAsync<{ sub: string; ver?: number; app?: string }>(
        rawRefreshToken,
        { secret: authConfig.refreshSecret },
      );
      userId = payload.sub;
      ver = payload.ver ?? 0;
      app = payload.app;
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const user = await this.usersService.findById(userId);
    if (!user || (user.tokenVersion ?? 0) !== ver) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    return this.issueTokenPair(userId, app);
  }

  async softDelete(user: UserResponse): Promise<void> {
    await this.usersService.remove(user.id);
  }

  async verifyAccessToken(token: string): Promise<JwtPayloadType> {
    const authConfig = this.configService.getOrThrow('auth', { infer: true });

    try {
      const payload = await this.jwtService.verifyAsync<JwtPayloadType>(token, {
        secret: authConfig.secret,
      });

      return payload;
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
  }

  async validateTokenAndGetUser(token: string): Promise<Session | null> {
    const authConfig = this.configService.getOrThrow('auth', { infer: true });
    let payload: JwtPayloadType;

    try {
      payload = await this.jwtService.verifyAsync<JwtPayloadType>(token, {
        secret: authConfig.secret,
      });
    } catch {
      return null;
    }

    const user = await this.usersService.findById(payload.sub);
    if (!user) return null;
    if ((user.tokenVersion ?? 0) !== (payload.ver ?? 0)) return null;

    const roles = await this.usersService.getUserWorkspaceRoles(user.id);
    return { id: user.id, hash: token, user, roles, app: payload.app };
  }

}
