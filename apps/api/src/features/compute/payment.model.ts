import { Field, Float, ObjectType, registerEnumType } from '@nestjs/graphql';
import { PAYMENT_PURPOSES } from '@sandworm/postgresql-typeorm';

// GraphQL needs an enum object; built from the entity's list so the two cannot drift
export const PaymentPurposeEnum = Object.fromEntries(PAYMENT_PURPOSES.map((p) => [p, p]));
registerEnumType(PaymentPurposeEnum, { name: 'PaymentPurpose' });

// How to pay in USDC: where to send it and what things cost
@ObjectType()
export class CryptoPaymentInfo {
  @Field({ description: 'False until a treasury address is set' })
  enabled!: boolean;

  @Field(() => String, { nullable: true })
  treasuryAddress!: string | null;

  @Field(() => Float) individualMonthUsd!: number;
  @Field(() => Float) individualYearUsd!: number;
  @Field(() => Float) teamMonthUsd!: number;
  @Field(() => Float) teamYearUsd!: number;
}
