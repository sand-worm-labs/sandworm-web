import { BadRequestException } from '@nestjs/common';
import { Plan } from '@sandworm/postgresql-typeorm';
import { getPaymentStatus } from '@base-org/account';
import { PaymentService } from '../payment.service';

jest.mock('@base-org/account', () => ({ getPaymentStatus: jest.fn() }));
jest.mock('../compute.service', () => ({ ComputeService: class {} }));

const TREASURY = '0x1111111111111111111111111111111111111111';
const ID = `0x${'a'.repeat(64)}`;
const status = getPaymentStatus as jest.Mock;

// What Base Pay reports for a payment of `amount` to `recipient`
const paid = (amount: string, recipient = TREASURY, state = 'completed') =>
  status.mockResolvedValue({ status: state, id: ID, message: '', amount, recipient });

function makeService(plan = Plan.FREE) {
  const workspaces = { findOneByOrFail: jest.fn().mockResolvedValue({ id: 'w1', plan, planExpiresAt: null, isPersonal: true }), update: jest.fn() };
  const payments = { exist: jest.fn().mockResolvedValue(false), insert: jest.fn() };
  const compute = { topUp: jest.fn(), forget: jest.fn() };
  const config = { getOrThrow: () => ({ payment: { treasuryAddress: TREASURY, individualMonthUsd: 50, individualYearUsd: 600, teamMonthUsd: 300, teamYearUsd: 3600 } }) };
  return { service: new PaymentService(workspaces as any, payments as any, compute as any, config as any), workspaces, payments, compute };
}

describe('PaymentService.confirm', () => {
  beforeEach(() => status.mockReset());

  it('makes a personal workspace Pro for 30 days, checking the Individual price against the treasury', async () => {
    paid('50.00');
    const { service, workspaces, payments } = makeService();
    await service.confirm('w1', 'u1', ID, 'individual_month');

    expect(status).toHaveBeenCalledWith(expect.objectContaining({ id: ID, expectedPayment: { amount: '50.00', recipient: TREASURY } }));
    expect(payments.insert).toHaveBeenCalledWith(expect.objectContaining({ txHash: ID, amountUsd: '50.00', purpose: 'individual_month', chainId: 8453 }));
    const [, change] = workspaces.update.mock.calls[0];
    expect(change.plan).toBe(Plan.PRO);
    expect(Math.round((change.planExpiresAt.getTime() - Date.now()) / 86_400_000)).toBe(30);
  });

  it('refuses a payment that failed, went elsewhere, or is short of the price', async () => {
    paid('50.00', TREASURY, 'failed');
    await expect(makeService().service.confirm('w1', 'u1', ID, 'individual_month')).rejects.toThrow(BadRequestException);
    paid('50.00', '0x3333333333333333333333333333333333333333');
    await expect(makeService().service.confirm('w1', 'u1', ID, 'individual_month')).rejects.toThrow(BadRequestException);
    paid('10.00');
    await expect(makeService().service.confirm('w1', 'u1', ID, 'individual_month')).rejects.toThrow('needs $50');
  });

  it('asks to try again while the payment is not on chain yet, and refuses one used before', async () => {
    paid('50.00', TREASURY, 'pending');
    await expect(makeService().service.confirm('w1', 'u1', ID, 'individual_month')).rejects.toThrow('not on chain yet');

    const used = makeService();
    used.payments.exist.mockResolvedValue(true);
    await expect(used.service.confirm('w1', 'u1', ID, 'individual_month')).rejects.toThrow('already been used');
  });

  it('refuses Team for a personal workspace', async () => {
    paid('300.00');
    await expect(makeService().service.confirm('w1', 'u1', ID, 'team_month')).rejects.toThrow('pay for Individual');
  });

  it('refuses credits under $10', async () => {
    paid('5.00');
    await expect(makeService().service.confirm('w1', 'u1', ID, 'credits')).rejects.toThrow('needs $10');
  });

  it('adds what was paid as credits for the month', async () => {
    paid('25.00');
    const { service, compute, workspaces } = makeService();
    await service.confirm('w1', 'u1', ID, 'credits');

    expect(status).toHaveBeenCalledWith(expect.not.objectContaining({ expectedPayment: expect.anything() }));
    expect(compute.topUp).toHaveBeenCalledWith('w1', 25);
    expect(workspaces.update).not.toHaveBeenCalled();
  });
});
