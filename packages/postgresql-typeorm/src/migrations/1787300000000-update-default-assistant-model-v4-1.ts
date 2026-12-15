import { MigrationInterface, QueryRunner } from "typeorm";

export class UpdateDefaultAssistantModelV411787300000000 implements MigrationInterface {
    name = 'UpdateDefaultAssistantModelV411787300000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "workspaces" ALTER COLUMN "assistant_model" SET DEFAULT 'deepseek/deepseek-v4.1-flash'
        `);
        await queryRunner.query(`
            UPDATE "workspaces" SET "assistant_model" = 'deepseek/deepseek-v4.1-flash'
            WHERE "assistant_model" = 'deepseek/deepseek-v4-flash-0731'
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            ALTER TABLE "workspaces" ALTER COLUMN "assistant_model" SET DEFAULT 'deepseek/deepseek-v4-flash-0731'
        `);
        await queryRunner.query(`
            UPDATE "workspaces" SET "assistant_model" = 'deepseek/deepseek-v4-flash-0731'
            WHERE "assistant_model" = 'deepseek/deepseek-v4.1-flash'
        `);
    }
}
