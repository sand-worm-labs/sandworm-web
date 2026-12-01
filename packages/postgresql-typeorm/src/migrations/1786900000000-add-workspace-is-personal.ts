import { MigrationInterface, QueryRunner } from "typeorm";

// Marks the workspace each person was given first as their personal one, and allows one for each person.
export class AddWorkspaceIsPersonal1786900000000 implements MigrationInterface {
    name = 'AddWorkspaceIsPersonal1786900000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "workspaces" ADD "is_personal" boolean NOT NULL DEFAULT false`);
        await queryRunner.query(`UPDATE "workspaces" SET "is_personal" = true WHERE "id" IN (SELECT DISTINCT ON ("owner_id") "id" FROM "workspaces" WHERE "owner_id" IS NOT NULL ORDER BY "owner_id", "created_at" ASC)`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_workspaces_personal_owner" ON "workspaces" ("owner_id") WHERE "is_personal"`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP INDEX "UQ_workspaces_personal_owner"`);
        await queryRunner.query(`ALTER TABLE "workspaces" DROP COLUMN "is_personal"`);
    }
}
