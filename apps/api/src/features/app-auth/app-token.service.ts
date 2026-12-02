import { AllConfigType } from '@/core/config/config.type';
import { AuthService } from '@/features/auth/core/auth.service';
import { DynamicSignInService } from '@/features/auth/dynamic/dynamic-sign-in.service';
import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'crypto';

const sameText = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

type SecretSlot = 'current' | 'next';

// How one of our own server-side apps (Sandworm Stocks) signs a person in here without a browser: it presents the Dynamic token the person signed
// in with there, on its server, with an id and secret only it holds, and gets back the token pair a login here issues. The person already proved who
// they are to Dynamic, which is checked exactly as the login checks it, so no one is signed in on the app's word. Off until the app is set in the
// environment. Every answer is logged (never the secret or the tokens), so a run of refusals can be seen and alerted on.
@Injectable()
export class AppTokenService {
  private readonly logger = new Logger(AppTokenService.name);

  constructor(
    private readonly configService: ConfigService<AllConfigType>,
    private readonly dynamicSignIn: DynamicSignInService,
    private readonly authService: AuthService,
  ) {}

  async signIn(params: {
    clientId: string;
    clientSecret: string;
    dynamicToken: string;
    ip?: string;
  }) {
    const { clientId, ip } = params;
    const slot = this.checkApp(params.clientId, params.clientSecret, ip);

    // A Dynamic token that is refused is the same answer as the login gives: its own error says what was wrong with it
    const { user, roles } = await this.dynamicSignIn
      .signIn(params.dynamicToken)
      .catch((error: unknown) => {
        this.logger.warn(
          `App sign-in refused: app=${clientId} ip=${ip} reason=dynamic-token`,
        );
        throw error;
      });
    const tokens = await this.authService.issueTokenPair(user.id);

    // The slot shows when the old secret is no longer used, so it is safe to drop
    this.logger.log(
      `App sign-in: app=${clientId} user=${user.id} ip=${ip} secret=${slot}`,
    );
    return { user, roles, ...tokens };
  }

  private checkApp(
    clientId: string,
    clientSecret: string,
    ip?: string,
  ): SecretSlot {
    const {
      clientId: wantedId,
      clientSecret: wantedSecret,
      nextClientSecret,
    } = this.configService.getOrThrow('appAuth', { infer: true });
    if (!wantedId || !wantedSecret)
      throw new UnauthorizedException('Signing in for an app is not enabled');

    // Every one is compared even when an earlier one is wrong, so the time taken doesn't say which was
    const isIdRight = sameText(clientId, wantedId);
    const isCurrentRight = sameText(clientSecret, wantedSecret);
    const isNextRight = nextClientSecret
      ? sameText(clientSecret, nextClientSecret)
      : false;

    if (!isIdRight || !(isCurrentRight || isNextRight)) {
      this.logger.warn(
        `App sign-in refused: app=${clientId} ip=${ip} reason=credentials`,
      );
      throw new UnauthorizedException('Invalid app credentials');
    }
    return isCurrentRight ? 'current' : 'next';
  }
}
