import { MigrationInterface, QueryRunner } from "typeorm";

// Paying in crypto: each payment, a prepaid plan's end, credits bought for a month, and the base credits spent.
export class AddCryptoPayments1787100000000 implements MigrationInterface {
    name = 'AddCryptoPayments1787100000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            CREATE TABLE "payment" (
                "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                "workspace_id" uuid NOT NULL,
                "user_id" uuid,
                "purpose" character varying(24) NOT NULL,
                "chain_id" integer NOT NULL,
                "tx_hash" character varying(66) NOT NULL,
                "amount_usd" numeric(12,2) NOT NULL,
                "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
                "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
                CONSTRAINT "PK_payment_id" PRIMARY KEY ("id"),
                CONSTRAINT "CHK_payment_purpose" CHECK ("purpose" IN ('individual_month', 'individual_year', 'team_month', 'team_year', 'credits')),
                CONSTRAINT "FK_payment_workspace" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE,
                CONSTRAINT "FK_payment_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL
            )
        `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_payment_tx_hash" ON "payment" ("tx_hash")`);
        await queryRunner.query(`CREATE INDEX "IDX_payment_workspace" ON "payment" ("workspace_id")`);
        await queryRunner.query(`ALTER TABLE "workspaces" ADD "plan_expires_at" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "compute_usage" ADD "topped_up_usd" numeric(12,2) NOT NULL DEFAULT 0`);
        await queryRunner.query(`ALTER TABLE "compute_usage" ADD "base_spent_usd" numeric(14,6) NOT NULL DEFAULT 0`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "compute_usage" DROP COLUMN "base_spent_usd"`);
        await queryRunner.query(`ALTER TABLE "compute_usage" DROP COLUMN "topped_up_usd"`);
        await queryRunner.query(`ALTER TABLE "workspaces" DROP COLUMN "plan_expires_at"`);
        await queryRunner.query(`DROP INDEX "IDX_payment_workspace"`);
        await queryRunner.query(`DROP INDEX "UQ_payment_tx_hash"`);
        await queryRunner.query(`DROP TABLE "payment"`);
    }
}
