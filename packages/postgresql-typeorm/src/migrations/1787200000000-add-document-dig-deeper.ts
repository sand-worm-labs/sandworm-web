import { MigrationInterface, QueryRunner } from "typeorm";

// The investigations a published notebook offers its readers next ("Dig deeper").
export class AddDocumentDigDeeper1787200000000 implements MigrationInterface {
    name = 'AddDocumentDigDeeper1787200000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "document" ADD "dig_deeper" text array NOT NULL DEFAULT '{}'`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "document" DROP COLUMN "dig_deeper"`);
    }
}
