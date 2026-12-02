import { AuthProvidersEnum } from '@/common/enums/auth-providers.enum';
import { AuthService } from '@/features/auth/core/auth.service';
import { UserService } from '@/features/user/user.service';
import { Injectable } from '@nestjs/common';
import { AuthDynamicService } from './auth-dynamic.service';

// Finds or makes the account for a person Dynamic has verified. Shared by the browser login (POST /auth/dynamic/login) and by the OAuth token
// exchange that another of our apps makes for a person who signed in with Dynamic there, so both end up on the same account.
@Injectable()
export class DynamicSignInService {
  constructor(
    private readonly authDynamicService: AuthDynamicService,
    private readonly authService: AuthService,
    private readonly userService: UserService,
  ) {}

  async signIn(dynamicToken: string) {
    const { wallets, ...profile } =
      await this.authDynamicService.getProfileByToken(dynamicToken);
    const { user, roles } = await this.authService.validateSocialLogin(
      AuthProvidersEnum.dynamic,
      profile,
    );

    await this.keepWallets(user.id, wallets);
    return { user, roles };
  }

  // Keep the wallets Dynamic verified on the account, next to any it already has
  private async keepWallets(userId: string, wallets: string[]) {
    if (!wallets.length) return;

    const settings = await this.userService
      .getUserSettings(userId)
      .catch(() => null);
    const known = new Set(
      (settings?.wallets ?? []).map((w) => w.address.toLowerCase()),
    );
    const added = wallets.filter((address) => !known.has(address));
    if (!added.length) return;

    await this.userService.updateWallets(userId, [
      ...(settings?.wallets ?? []),
      ...added.map((address) => ({ chain: 'ethereum', address })),
    ]);
  }
}
