import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, type Relation } from 'typeorm';
import { AbstractEntity } from './abstract.entity';
import { UserEntity } from './user.entity';
import { WorkspaceEntity } from './workspace.entity';

export const PAYMENT_PURPOSES = ['individual_month', 'individual_year', 'team_month', 'team_year', 'credits'] as const;
export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];

// A payment a workspace made on-chain (USDC to our treasury), checked against the transaction before it counted. A
// transaction pays once: its hash is unique.
@Entity('payment')
@Index('IDX_payment_workspace', ['workspaceId'])
export class PaymentEntity extends AbstractEntity {
  constructor(data?: Partial<PaymentEntity>) {
    super();
    Object.assign(this, data);
  }

  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_payment_id' })
  id!: string;

  @Column({ name: 'workspace_id', type: 'uuid' })
  workspaceId!: string;

  // Who paid; null once they are deleted
  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId!: string | null;

  @Column({ type: 'varchar', length: 24 })
  purpose!: PaymentPurpose;

  @Column({ name: 'chain_id', type: 'integer' })
  chainId!: number;

  @Index('UQ_payment_tx_hash', { unique: true })
  @Column({ name: 'tx_hash', type: 'varchar', length: 66 })
  txHash!: string;

  // numeric comes back from Postgres as a string
  @Column({ name: 'amount_usd', type: 'numeric', precision: 12, scale: 2 })
  amountUsd!: string;

  @ManyToOne(() => WorkspaceEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workspace_id', referencedColumnName: 'id', foreignKeyConstraintName: 'FK_payment_workspace' })
  workspace!: Relation<WorkspaceEntity>;

  @ManyToOne(() => UserEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'user_id', referencedColumnName: 'id', foreignKeyConstraintName: 'FK_payment_user' })
  user!: Relation<UserEntity> | null;
}
