import { Field, ObjectType, registerEnumType } from '@nestjs/graphql';
import {
  BooleanField,
  StringField,
  StringFieldOptional,
  UUIDField,
  NumberField,
  DateField,
  DateFieldOptional,
  UUIDFieldOptional,
  EnumField,
} from '@sandworm/graphql';
import {
  DocumentEntity,
  DocumentRuntime,
  DocumentVisibility,
} from '@sandworm/postgresql-typeorm';
import { GraphQLJSON } from 'graphql-type-json';

registerEnumType(DocumentVisibility, { name: 'DocumentVisibility' });
registerEnumType(DocumentRuntime, { name: 'DocumentRuntime' });

@ObjectType()
export class Document {
  @UUIDField()
  id!: string;

  @StringFieldOptional()
  slug!: string | null;

  @StringField()
  title!: string;

  @UUIDField()
  authorId!: string;

  @UUIDField()
  workspaceId!: string;

  @UUIDFieldOptional()
  parentId!: string | null;

  @BooleanField()
  runUnexecutedBlocks!: boolean;

  @BooleanField()
  runSQLSelection!: boolean;

  @BooleanField()
  shareLinksWithoutSidebar!: boolean;

  @BooleanField({ defaultValue: true })
  isDashboardPublic: boolean = true;

  @EnumField(() => DocumentRuntime, { defaultValue: DocumentRuntime.CLOUD })
  runtime: DocumentRuntime = DocumentRuntime.CLOUD;

  @StringFieldOptional()
  icon!: string | null;

  @NumberField()
  orderIndex!: number;

  @DateFieldOptional()
  deletedAt!: Date | null;

  @DateField()
  createdAt!: Date;

  @DateField()
  updatedAt!: Date;

  @NumberField()
  version!: number;

  // Publish feature fields
  @DateFieldOptional()
  publishedAt!: Date | null;

  @StringFieldOptional()
  description!: string | null;

  @Field(() => [String])
  tags!: string[];

  @Field(() => [String], { description: 'Investigations a reader is offered next ("Dig deeper"), written when it is published' })
  digDeeper!: string[];

  @Field(() => GraphQLJSON, { nullable: true, description: 'Showcase metadata, when the notebook is part of the Showcase' })
  showcase!: Record<string, unknown> | null;

  @Field(() => DocumentVisibility)
  visibility: DocumentVisibility = DocumentVisibility.WORKSPACE;

  @BooleanField({ defaultValue: false })
  isDataApp: boolean = false;

  @BooleanField({ defaultValue: true })
  isSyncedWithYjs: boolean = true;

  @BooleanField({ defaultValue: false })
  hasDashboard: boolean = false;

  @StringField({ defaultValue: '' })
  appId: string = '';

  @NumberField({ defaultValue: 0 })
  clock: number = 0;

  @NumberField({ defaultValue: 0 })
  appClock: number = 0;

  @Field(() => GraphQLJSON, { defaultValue: {} })
  userAppClock: Record<string, number> = {};

  // Socket-only — deliberately not a @Field(), since GraphQL already
  // resolves `author` via a separate @ResolveField on this type (adding
  // one here would collide with it). Populated only when the entity was
  // fetched with the `author` relation loaded, so live socket broadcasts
  // (workspace-documents / workspace-document-update) can carry basic
  // author info without a GraphQL round-trip.
  author?: {
    id: string;
    username: string | null;
    firstName: string | null;
    lastName: string | null;
    avater: string | null;
  } | null;

  static fromEntity(entity: DocumentEntity): Document {
    const document = new Document();
    document.id = entity.id;
    document.slug = entity.slug;
    document.title = entity.title;
    document.authorId = entity.authorId;
    document.workspaceId = entity.workspaceId;
    document.parentId = entity.parentId;
    document.runUnexecutedBlocks = entity.runUnexecutedBlocks;
    document.runSQLSelection = entity.runSQLSelection;
    document.shareLinksWithoutSidebar = entity.shareLinksWithoutSidebar;
    document.isDashboardPublic = entity.isDashboardPublic;
    document.runtime = entity.runtime ?? DocumentRuntime.CLOUD;
    document.orderIndex = entity.orderIndex;
    document.deletedAt = entity.deletedAt;
    document.createdAt = entity.createdAt;
    document.updatedAt = entity.updatedAt;
    document.version = entity.version;
    document.icon = null;

    // Publish feature defaults
    document.publishedAt = (entity as any).publishedAt ?? null;
    document.description = (entity as any).description ?? null;
    document.tags = (entity as any).tags ?? [];
    document.digDeeper = entity.digDeeper ?? [];
    document.showcase = entity.showcase ?? null;
    document.visibility = (entity as any).visibility ?? DocumentVisibility.WORKSPACE;
    document.isDataApp = (entity as any).isDataApp ?? false;
    document.isSyncedWithYjs = true;
    document.hasDashboard = false;
    document.appId = '';
    document.clock = 0;
    document.appClock = 0;
    document.userAppClock = {};

    document.author = entity.author
      ? {
          id: entity.author.id,
          username: entity.author.username ?? null,
          firstName: entity.author.firstName ?? null,
          lastName: entity.author.lastName ?? null,
          avater: entity.author.avater ?? null,
        }
      : null;

    return document;
  }

  static fromEntities(entities: DocumentEntity[]): Document[] {
    return entities.map((entity) => Document.fromEntity(entity));
  }
}