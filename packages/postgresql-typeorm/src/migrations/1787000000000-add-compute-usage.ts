import { MigrationInterface, QueryRunner } from "typeorm";

// Credits a workspace spent on notebook runs each month, and monthly credits that can be raised by hand for one workspace.
export class AddComputeUsage1787000000000 implements MigrationInterface {
    name = 'AddComputeUsage1787000000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "compute_usage" ("workspace_id" uuid NOT NULL, "month" date NOT NULL, "spent_usd" numeric(14,6) NOT NULL DEFAULT 0, CONSTRAINT "PK_compute_usage" PRIMARY KEY ("workspace_id", "month"), CONSTRAINT "FK_compute_usage_workspace" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE)`);
        await queryRunner.query(`ALTER TABLE "workspaces" ADD "monthly_credits_usd" numeric(12,2)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "workspaces" DROP COLUMN "monthly_credits_usd"`);
        await queryRunner.query(`DROP TABLE "compute_usage"`);
    }
}
