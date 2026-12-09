import { Args, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '@sandworm/graphql';
import type { PaymentPurpose } from '@sandworm/postgresql-typeorm';
import { WorkspaceMembershipService } from '@/features/workspace/service/workspace-membership.service';
import { ComputeBalance } from './compute.model';
import { ComputeService } from './compute.service';
import { CryptoPaymentInfo, PaymentPurposeEnum } from './payment.model';
import { PaymentService } from './payment.service';

@Resolver()
export class PaymentResolver {
  constructor(
    private readonly payment: PaymentService,
    private readonly compute: ComputeService,
    private readonly membership: WorkspaceMembershipService,
  ) {}

  @Query(() => CryptoPaymentInfo, { name: 'cryptoPayment', description: 'Where to send USDC, and what Pro costs' })
  cryptoPayment(): CryptoPaymentInfo {
    return this.payment.info();
  }

  @Mutation(() => ComputeBalance, {
    name: 'confirmCryptoPayment',
    description: 'Counts a USDC payment once it is on chain: Pro for a month or a year, or credits for this month',
  })
  async confirmCryptoPayment(
    @CurrentUser('id') userId: string,
    @Args('workspaceId') workspaceId: string,
    @Args('paymentId', { description: "What Base Pay's pay() returned" }) paymentId: string,
    @Args('purpose', { type: () => PaymentPurposeEnum }) purpose: PaymentPurpose,
  ): Promise<ComputeBalance> {
    await this.membership.assertActiveMember(workspaceId, userId);
    await this.payment.confirm(workspaceId, userId, paymentId, purpose);
    return this.compute.balance(workspaceId);
  }
}
