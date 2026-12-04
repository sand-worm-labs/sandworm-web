import { getPaymentStatus } from '@base-org/account';
import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { PaymentEntity, Plan, WorkspaceEntity, type PaymentPurpose } from '@sandworm/postgresql-typeorm';
import type { AllConfigType } from '@/core/config/config.type';
import { ComputeService } from './compute.service';
import type { CryptoPaymentInfo } from './payment.model';

// Paying in USDC on Base with Base Pay, straight to our treasury. The page pays with the Base Account SDK; the API checks
// the payment on chain with the same SDK and counts only what reached the treasury, once per payment. Pro is prepaid for a month or a year and goes back
// to free when it ends; credits bought count for the month they were bought in.
@Injectable()
export class PaymentService {
  constructor(
    @InjectRepository(WorkspaceEntity)
    private readonly workspaces: Repository<WorkspaceEntity>,
    @InjectRepository(PaymentEntity)
    private readonly payments: Repository<PaymentEntity>,
    private readonly compute: ComputeService,
    private readonly config: ConfigService<AllConfigType>,
  ) {}

  private get settings() {
    return this.config.getOrThrow('compute', { infer: true }).payment;
  }

  info(): CryptoPaymentInfo {
    const { treasuryAddress, individualMonthUsd, individualYearUsd, teamMonthUsd, teamYearUsd } = this.settings;
    return { enabled: !!treasuryAddress, treasuryAddress, individualMonthUsd, individualYearUsd, teamMonthUsd, teamYearUsd };
  }

  // What Pro costs for this purpose; null for credits, which are whatever was paid
  private priceOf(purpose: PaymentPurpose): number | null {
    const prices = this.settings;
    return {
      individual_month: prices.individualMonthUsd,
      individual_year: prices.individualYearUsd,
      team_month: prices.teamMonthUsd,
      team_year: prices.teamYearUsd,
      credits: null,
    }[purpose];
  }

  // `paymentId` is what Base Pay's pay() returned
  async confirm(workspaceId: string, userId: string, paymentId: string, purpose: PaymentPurpose): Promise<void> {
    const { treasuryAddress } = this.settings;
    if (!treasuryAddress) throw new BadRequestException('Paying in crypto is not set up yet');
    if (!/^0x[0-9a-fA-F]{64}$/.test(paymentId)) throw new BadRequestException('That is not a payment id');
    const id = paymentId.toLowerCase();
    if (await this.payments.exist({ where: { txHash: id } })) {
      throw new BadRequestException('This payment has already been used');
    }

    const workspace = await this.workspaces.findOneByOrFail({ id: workspaceId });
    if (purpose !== 'credits' && workspace.plan === Plan.ENTERPRISE) {
      throw new BadRequestException('This workspace is on Enterprise already');
    }
    // Individual is for a personal workspace, Team for a shared one
    if (purpose !== 'credits' && purpose.startsWith('individual') !== workspace.isPersonal) {
      throw new BadRequestException(workspace.isPersonal ? 'This is a personal workspace: pay for Individual' : 'This is a team workspace: pay for Team');
    }

    // A plan has a set price, so the SDK checks the transfer against it; credits are whatever was paid
    const priceUsd = this.priceOf(purpose);
    const payment = await getPaymentStatus({
      id,
      telemetry: false,
      ...(priceUsd !== null && { expectedPayment: { amount: priceUsd.toFixed(2), recipient: treasuryAddress as `0x${string}` } }),
    });
    if (payment.status === 'pending' || payment.status === 'not_found') {
      throw new BadRequestException('The payment is not on chain yet. Try again in a moment.');
    }
    if (payment.status !== 'completed' || payment.recipient?.toLowerCase() !== treasuryAddress.toLowerCase()) {
      throw new BadRequestException(payment.reason ?? payment.message ?? 'The payment did not reach Sandworm');
    }
    // Credits are bought $10 at least
    const paidUsd = Number(payment.amount);
    const neededUsd = priceUsd ?? 10;
    if (paidUsd < neededUsd) {
      throw new BadRequestException(`This payment sent $${paidUsd.toFixed(2)}; it needs $${neededUsd}`);
    }

    // The unique id is the real guard against paying twice with one payment, even when two confirms race
    await this.payments.insert({ workspaceId, userId, purpose, chainId: 8453, txHash: id, amountUsd: paidUsd.toFixed(2) });

    if (purpose === 'credits') {
      await this.compute.topUp(workspaceId, paidUsd);
      return;
    }
    // A plan paid again before it ends runs on from its end
    const now = new Date();
    const runsOn = workspace.plan === Plan.PRO && workspace.planExpiresAt && workspace.planExpiresAt > now;
    const expiresAt = new Date(runsOn ? workspace.planExpiresAt! : now);
    expiresAt.setUTCDate(expiresAt.getUTCDate() + (purpose.endsWith('_month') ? 30 : 365));
    await this.workspaces.update(workspaceId, { plan: Plan.PRO, planExpiresAt: expiresAt });
    this.compute.forget(workspaceId);
  }

  // A prepaid plan that ran out goes back to free
  @Cron(CronExpression.EVERY_HOUR)
  async expirePlans(): Promise<void> {
    await this.workspaces.update({ planExpiresAt: LessThan(new Date()) }, { plan: Plan.FREE, planExpiresAt: null });
  }
}
