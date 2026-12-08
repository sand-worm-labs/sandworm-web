import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  type Relation,
  OneToOne,
  JoinColumn,
} from 'typeorm';
import { Plan } from './enums';
import { UserEntity } from './user.entity';
import { AbstractEntity } from './abstract.entity';
import { TutorialEntity } from './tutorial.entity';
import { DocumentEntity } from './document.entity';
import { EnvironmentEntity } from './environment.entity';
import { EnvironmentVariableEntity } from './environment_variable.entity';
import { UserWorkspaceEntity } from './user-workspace.entity';
import { ChatEntity } from './chat.entity';

@Entity('workspaces')
export class WorkspaceEntity extends AbstractEntity {
  
  @PrimaryGeneratedColumn('uuid', {
    primaryKeyConstraintName: 'PK_workspace_id',
  })
  id!: string;

  @Column({ nullable: false })
  icon?: string;

  @Column()
  name!: string;

  @Column({ nullable: true })
  source?: string;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  useCases!: string[];

  @Column({ name: 'use_context', nullable: true })
  useContext?: string;

  @Column({ type: 'enum', enum: Plan, default: Plan.FREE })
  plan!: Plan;

  @Column({ name: 'owner_id', nullable: true })
  ownerId!: string;

  // The workspace a person is given when they join, which is theirs alone: what runs for them from another app (Stocks) runs here
  @Column({ name: 'is_personal', default: false })
  isPersonal!: boolean;

  // Credits (US dollars) a month, in place of its plan's (raised by hand); empty means the plan's
  @Column({ name: 'monthly_credits_usd', type: 'numeric', precision: 12, scale: 2, nullable: true })
  monthlyCreditsUsd?: string | null;

  // A plan paid for in crypto is prepaid: it lasts until then, and the workspace goes back to free after. Empty for a
  // plan that does not expire (free, set by hand).
  @Column({ name: 'plan_expires_at', type: 'timestamptz', nullable: true })
  planExpiresAt?: Date | null;

  @Column({ name: 'assistant_model', default: 'deepseek/deepseek-v4-flash-0731' })
  assistantModel!: string;

  // ─── Relations ───
  @ManyToOne(() => UserEntity, (user) => user.ownedWorkspaces, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'owner_id' })
  owner!: Relation<UserEntity>;

  @OneToMany(() => DocumentEntity, (document) => document.workspace)
  documents!: Relation<DocumentEntity[]>;

  @OneToMany(() => ChatEntity, (chat) => chat.workspace)
  chats!: Relation<ChatEntity[]>;

  @OneToMany(() => TutorialEntity, (tutorial) => tutorial.workspace)
  onboardingTutorials!: Relation<TutorialEntity[]>;

  @OneToOne(() => EnvironmentEntity, (environment) => environment.workspace, {
    onDelete: 'CASCADE',
  })
  environment?: Relation<EnvironmentEntity>;

  @OneToMany(() => EnvironmentVariableEntity, (envVar) => envVar.workspace, {
    onDelete: 'CASCADE',
  })
  environmentVariables!: Relation<EnvironmentVariableEntity[]>;

  @OneToMany(() => UserWorkspaceEntity, (uw) => uw.workspace)
  users!: Relation<UserWorkspaceEntity[]>;
}