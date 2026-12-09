import { ErrorCode } from '@/constants/error-code.constant';
import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { ValidationException } from '@sandworm/graphql';
import { WorkspaceMembershipService } from '../../workspace/service/workspace-membership.service';
import {
  DocumentEntity,
  FavoriteEntity,
  YjsDocumentEntity,
  DocumentVisibility,
  DocumentForkEntity,
  UserEntity,
  ExecutionScheduleEntity,
  runsInBrowser,
} from '@sandworm/postgresql-typeorm';
import { getBlocks, isJavaScriptBlock } from '@sandworm/editor';
import * as Y from 'yjs';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { SEARCH_INDEX_STALE_EVENT } from '@/features/search/search.events';
import { DataSource, FindOptionsWhere, In, IsNull, Repository } from 'typeorm';
import { YjsDocumentService } from "@/features/collaboration/yjs/yjs-document.service"
import { DigDeeperService } from "./dig-deeper.service"
import {
  CreateDocumentInput,
  DeleteDocumentInput,
  DuplicateDocumentInput,
  RestoreDocumentInput,
  UpdateDocumentInput,
  ForkDocumentInput,
  PublishDocumentMetaInput
} from '../dto/document.dto';
import { Document } from '../model/document.model';
import { generateUnlistedSlug } from './unlisted-slug';
import { DocumentTreeService } from './document-tree.service';


@Injectable()
export class DocumentService {
  private readonly logger = new Logger(DocumentService.name);

  constructor(
    @InjectDataSource()
    private readonly dataSource: DataSource,
    @InjectRepository(DocumentEntity)
    private readonly documentRepository: Repository<DocumentEntity>,
    @InjectRepository(FavoriteEntity)
    private readonly favoriteRepository: Repository<FavoriteEntity>,
    @InjectRepository(DocumentForkEntity)
    private readonly forkRepository: Repository<DocumentForkEntity>,
    @InjectRepository(YjsDocumentEntity)
    private readonly yjsDocumentRepository: Repository<YjsDocumentEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly documentTreeService: DocumentTreeService,
    private readonly yjsDocumentService: YjsDocumentService,
    @Inject(forwardRef(() => WorkspaceMembershipService))
    private readonly workspaceMembershipService: WorkspaceMembershipService,
    private readonly eventEmitter: EventEmitter2,
    private readonly digDeeper: DigDeeperService,
  ) { }

  // What the app's search shows changed (a notebook went public or private, was deleted,
  // or its dashboard was shown or hidden). The index rebuilds shortly after.
  private searchIndexIsStale(): void {
    this.eventEmitter.emit(SEARCH_INDEX_STALE_EVENT);
  }

  async getDocument(
    documentId: string,
    workspaceId: string,
  ): Promise<Document> {
    const document = await this.documentRepository.findOne({
      where: { id: documentId, workspaceId },
    });

    if (!document) {
      throw new ValidationException(ErrorCode.E003);
    }

    return Document.fromEntity(document);
  }

  async getDocumentState(
    documentId: string,
    workspaceId: string,
    userId: string,
    isApp = false,
  ): Promise<string> {
    await this.workspaceMembershipService.assertActiveMember(workspaceId, userId);

    const document = await this.documentRepository.findOne({
      where: { id: documentId, workspaceId },
    });

    if (!document) {
      throw new ValidationException(ErrorCode.E003);
    }

    const state = await this.yjsDocumentService.getYDocState(documentId, isApp, isApp ? userId : undefined);

    if (!state) {
      throw new ValidationException(ErrorCode.E003);
    }

    return state;
  }

  async getChildren(parentId: string): Promise<Document[]> {
    const documents = await this.documentRepository.find({
      // TypeORM ignores a bare null in where, so trashed children need IsNull().
      where: { parentId, deletedAt: IsNull() },
      order: { orderIndex: 'ASC' },
    });

    return Document.fromEntities(documents);
  }

  // A document nests only under a live document of the same workspace, and
  // never under itself or one of its own descendants (that would cut the
  // subtree off from the root).
  private async assertValidParent(
    workspaceId: string,
    parentId: string | null | undefined,
    documentId?: string,
  ): Promise<void> {
    const seen = new Set<string>();
    let id = parentId ?? null;
    while (id && !seen.has(id)) {
      if (id === documentId) {
        throw new ValidationException(
          ErrorCode.V000,
          'A notebook cannot be nested under itself or under one of its own nested notebooks',
        );
      }
      seen.add(id);
      const doc = await this.documentRepository.findOne({
        where: { id, workspaceId, deletedAt: IsNull() },
        select: ['id', 'parentId'],
      });
      if (!doc) {
        throw new ValidationException(ErrorCode.V000, 'The parent notebook was not found in this workspace');
      }
      id = doc.parentId;
    }
  }

  async createDocument(
    workspaceId: string,
    userId: string,
    input: CreateDocumentInput,
  ): Promise<Document> {
    await this.assertValidParent(workspaceId, input.parentId);
    const documentEntity = await this.documentTreeService.createDocument(
      workspaceId,
      userId,
      input.title ?? '',
      input.parentId ?? null,
      input.orderIndex ?? -1,
      1,
      undefined,
      input.runtime,
    );

    const document = Document.fromEntity(documentEntity);
    await this.documentTreeService.emitDocumentUpdate(workspaceId, document);
    return document;
  }

  // JavaScript cells run in the reader's browser and nowhere else. The server
  // runs a cloud notebook and would skip them without a word, so a notebook
  // that has any can't become a cloud notebook until they are removed.
  private async assertNoJavaScriptCells(documentId: string): Promise<void> {
    const state = await this.yjsDocumentService.getYDocState(documentId, false);
    if (!state) return;

    const ydoc = new Y.Doc();
    Y.applyUpdate(ydoc, Buffer.from(state, 'base64'));
    const count = Array.from(getBlocks(ydoc).values()).filter(isJavaScriptBlock).length;
    ydoc.destroy();

    if (count > 0) {
      throw new ValidationException(
        ErrorCode.V000,
        `This notebook has ${count} JavaScript ${count === 1 ? 'cell' : 'cells'}, which only run in the browser. Delete ${count === 1 ? 'it' : 'them'} before changing the notebook to Cloud`,
      );
    }
  }

  async updateDocument(
    documentId: string,
    workspaceId: string,
    input: UpdateDocumentInput,
  ): Promise<Document> {
    const document = await this.documentRepository.findOne({
      where: { id: documentId, workspaceId },
    });

    if (!document) {
      throw new ValidationException(ErrorCode.E003);
    }

    // Before anything is changed: a refused type change changes nothing else.
    if (input.runtime !== undefined && !runsInBrowser(input.runtime) && runsInBrowser(document.runtime)) {
      await this.assertNoJavaScriptCells(documentId);
    }

    if (input.parentId !== undefined || input.orderIndex !== undefined) {
      // null moves the document to the top level, so only undefined keeps the parent.
      const newParentId = input.parentId !== undefined ? input.parentId : document.parentId;
      if (newParentId !== document.parentId) {
        await this.assertValidParent(workspaceId, newParentId, documentId);
      }
      const newOrderIndex = input.orderIndex ?? document.orderIndex;

      if (newParentId !== document.parentId || newOrderIndex !== document.orderIndex) {
        await this.documentTreeService.moveDocument(
          documentId,
          workspaceId,
          newParentId,
          newOrderIndex,
        );
      }
    }

    // Handle title update
    if (input.title !== undefined && input.title !== document.title) {
      await this.documentTreeService.updateDocumentTitle(
        documentId,
        workspaceId,
        input.title,
      );
    }
    const updatedDocument = await this.documentRepository.findOne({
      where: { id: documentId, workspaceId },
      relations: { author: true },
    });

    if (!updatedDocument) {
      throw new ValidationException(ErrorCode.E003);
    }

    if (input.runUnexecutedBlocks !== undefined) {
      updatedDocument.runUnexecutedBlocks = input.runUnexecutedBlocks;
    }
    if (input.runSQLSelection !== undefined) {
      updatedDocument.runSQLSelection = input.runSQLSelection;
    }
    if (input.shareLinksWithoutSidebar !== undefined) {
      updatedDocument.shareLinksWithoutSidebar = input.shareLinksWithoutSidebar;
    }
    if (input.isDashboardPublic !== undefined) {
      updatedDocument.isDashboardPublic = input.isDashboardPublic;
      this.searchIndexIsStale();
    }
    if (input.runtime !== undefined) {
      updatedDocument.runtime = input.runtime;
    }
    await this.documentRepository.save(updatedDocument);

    // Schedules only run cloud notebooks: one left on a notebook that now runs
    // in the browser would fail on every tick.
    if (input.runtime !== undefined && runsInBrowser(input.runtime) && !runsInBrowser(document.runtime)) {
      await this.dataSource.getRepository(ExecutionScheduleEntity).delete({ documentId });
    }
    const result = Document.fromEntity(updatedDocument);

    // Emit events
    await this.documentTreeService.emitDocumentUpdate(workspaceId, result);
    return result;
  }

  async deleteDocument(input: DeleteDocumentInput): Promise<boolean> {
    const { documentId, workspaceId, isPermanent } = input;

    const document = await this.documentRepository.findOne({
      where: { id: documentId, workspaceId },
    });

    this.logger.log(`Document deleted: ${documentId} (permanent: ${isPermanent})`, document);

    if (!document) {
      throw new ValidationException(ErrorCode.E003);
    }

    await this.documentTreeService.deleteDocument(
      documentId,
      workspaceId,
      !isPermanent, // softDelete = !isPermanent
    );

    // Emit events
    await this.documentTreeService.emitWorkspaceDocuments(workspaceId);
    this.searchIndexIsStale();
    return true;
  }

  async emptyTrash(workspaceId: string): Promise<boolean> {
    await this.documentTreeService.emptyTrash(workspaceId);
    await this.documentTreeService.emitWorkspaceDocuments(workspaceId);
    return true;
  }

  async restoreDocument(input: RestoreDocumentInput): Promise<Document> {
    const { documentId, workspaceId } = input;

    const document = await this.documentRepository.findOne({
      where: { id: documentId, workspaceId },
      withDeleted: true,
    });

    if (!document) {
      throw new ValidationException(ErrorCode.E003);
    }

    const restoredDocument = await this.documentTreeService.restoreDocument(
      documentId,
      workspaceId,
    );

    const result = Document.fromEntity(restoredDocument);
    await this.documentTreeService.emitWorkspaceDocuments(workspaceId);
    return result;
  }

  async duplicateDocument(
    userId: string,
    input: DuplicateDocumentInput,
  ): Promise<Document> {
    const { documentId, workspaceId } = input;

    const duplicated = await this.dataSource.transaction(async (m) => {
      const repo = m.getRepository(DocumentEntity);

      const original = await repo.findOne({
        where: { id: documentId, workspaceId, deletedAt: null },
      });
      if (!original) throw new ValidationException(ErrorCode.E003);

      return this.documentTreeService.duplicateDocument(documentId, workspaceId, userId, m);
    });

    const result = Document.fromEntity(duplicated);
    await this.documentTreeService.emitWorkspaceDocuments(workspaceId);
    return result;
  }

  async addFavoriteDocument(
    userId: string,
    documentId: string,
    workspaceId?: string,
  ): Promise<Document> {

    let where: FindOptionsWhere<DocumentEntity> = {
      id: documentId,
      deletedAt: null,
    };

    if (workspaceId) {
      where.workspaceId = workspaceId;
    } else {
      where.visibility = DocumentVisibility.PUBLIC;
    }

    const document = await this.documentRepository.findOne({ where });

    if (!document) {
      throw new ValidationException(ErrorCode.E003);
    }

    await this.favoriteRepository
      .createQueryBuilder()
      .insert()
      .values({ userId, documentId: document.id })
      .orIgnore()
      .execute();

    return Document.fromEntity(document);
  }

  async removeFavoriteDocument(
    userId: string,
    documentId: string,
    workspaceId?: string,
  ): Promise<Document> {
    let where: FindOptionsWhere<DocumentEntity> = {
      id: documentId,
      deletedAt: null,
    };

    if (workspaceId) {
      where.workspaceId = workspaceId;
    } else {
      where.visibility = DocumentVisibility.PUBLIC;
    }

    const document = await this.documentRepository.findOne({ where });

    if (!document) {
      throw new ValidationException(ErrorCode.E003);
    }

    const result = await this.favoriteRepository.delete({
      userId,
      documentId: document.id,
    });

    if (result.affected === 0) {
      throw new ValidationException(ErrorCode.E004);
    }

    return Document.fromEntity(document);
  }

  async forkDocument(
    userId: string,
    input: ForkDocumentInput,
  ): Promise<Document> {
    const { documentId, targetWorkspaceId } = input;

    const forked = await this.dataSource.transaction(async (m) => {
      const docRepo = m.getRepository(DocumentEntity);
      const forkRepo = m.getRepository(DocumentForkEntity);

      const original = await docRepo.findOne({
        where: { id: documentId, deletedAt: null },
      });
      if (!original) throw new ValidationException(ErrorCode.E003);

      // source must be published — you don't want a document that is not public
      if (original.visibility !== DocumentVisibility.PUBLIC) {
        throw new ValidationException(ErrorCode.E003);
      }

      const duplicated = await this.documentTreeService.duplicateDocument(
        documentId,
        targetWorkspaceId,
        userId,
        m,
        false
      );

      await forkRepo.save(
        forkRepo.create({
          sourceDocumentId: documentId,
          forkedDocumentId: duplicated.id,
          userId,
        }),
      );

      return duplicated;
    });

    const result = Document.fromEntity(forked);
    await this.documentTreeService.emitWorkspaceDocuments(targetWorkspaceId);
    return result;
  }

  async getFavoriteDocuments(userId: string, workspaceId: string): Promise<Document[]> {
    const favorites = await this.favoriteRepository.find({
      where: { userId },
    });

    const documentIds = favorites.map((fav) => fav.documentId);
    if (documentIds.length === 0) {
      return [];
    }

    const documents = await this.documentRepository.find({
      where: {
        id: In(documentIds),
        workspaceId,
        deletedAt: null,
      },
    });

    return Document.fromEntities(documents);
  }

  private async generateUniqueSlug(title: string, documentId: string): Promise<string> {
    const base = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 50) || 'notebook';

    const suffix = documentId.slice(0, 8);
    const candidate = `${base}-${suffix}`;

    const existing = await this.documentRepository.findOne({
      where: { slug: candidate },
    });

    return existing ? `${candidate}-${Date.now()}` : candidate;
  }

  async publishDocument(
    documentId: string,
    workspaceId: string,
    meta?: PublishDocumentMetaInput,
  ): Promise<Document> {
    const document = await this.documentRepository.findOne({
      where: { id: documentId, workspaceId },
      relations: { author: true },
    });

    if (!document) throw new ValidationException(ErrorCode.E003);

    const yjsDoc = await this.yjsDocumentRepository.findOne({
      where: { documentId },
    });

    if (!yjsDoc) throw new ValidationException(ErrorCode.E003);

    if (!document.slug) {
      document.slug = await this.generateUniqueSlug(document.title, documentId);
    }

    document.publishedAt = new Date();
    await this.yjsDocumentService.publishDocument(documentId);
    document.visibility = DocumentVisibility.PUBLIC;

    this.applyPublishMeta(document, meta);

    await this.documentRepository.save(document);

    // Written by the model only when the publisher gave none, in the background:
    // publishing never waits on the model, nor fails with it
    if (meta?.digDeeper === undefined) {
      this.digDeeper.write(documentId, workspaceId).catch(err =>
        this.logger.warn(`Dig deeper questions not written for ${documentId}: ${err instanceof Error ? err.message : err}`),
      );
    }

    const result = Document.fromEntity(document);
    await this.documentTreeService.emitDocumentUpdate(workspaceId, result);
    this.searchIndexIsStale();
    return result;
  }

  // Only overwrite when explicitly provided — the no-meta "quick publish"
  // path (useDocument.ts -> api.publish(documentId)) must not wipe
  // metadata a previous Share-modal save already persisted.
  private applyPublishMeta(document: DocumentEntity, meta?: PublishDocumentMetaInput): void {
    if (meta?.description !== undefined) {
      document.description = meta.description;
    }
    if (meta?.tags !== undefined) {
      document.tags = meta.tags;
    }
    if (meta?.digDeeper !== undefined) {
      document.digDeeper = meta.digDeeper.map(q => q.trim()).filter(Boolean).slice(0, 3);
    }
  }

  // Shared by link alone: anyone who has the address can read it, with no sign-in, and nothing lists it.
  // Explore, trending, search, profiles and the showcase all filter on PUBLIC, so UNLISTED never reaches them.
  // The address carries a random token (see generateUnlistedSlug). A new token is made whenever the notebook becomes
  // unlisted again, and on `rotate`, so an address that was revoked or rotated away stays dead.
  async setDocumentUnlisted(
    documentId: string,
    workspaceId: string,
    options: { rotate?: boolean; meta?: PublishDocumentMetaInput } = {},
  ): Promise<Document> {
    const document = await this.documentRepository.findOne({
      where: { id: documentId, workspaceId },
      relations: { author: true },
    });

    if (!document || document.deletedAt) throw new ValidationException(ErrorCode.E003);

    const yjsDoc = await this.yjsDocumentRepository.findOne({
      where: { documentId },
    });

    if (!yjsDoc) throw new ValidationException(ErrorCode.E003);

    const alreadyUnlisted = document.visibility === DocumentVisibility.UNLISTED && !!document.slug;
    if (!alreadyUnlisted || options.rotate) {
      document.slug = generateUnlistedSlug(document.title);
    }

    // The page reads the published copy, so publish a fresh snapshot of it.
    await this.yjsDocumentService.publishDocument(documentId);
    document.publishedAt = new Date();
    document.visibility = DocumentVisibility.UNLISTED;
    this.applyPublishMeta(document, options.meta);

    await this.documentRepository.save(document);

    const result = Document.fromEntity(document);
    await this.documentTreeService.emitDocumentUpdate(workspaceId, result);
    this.searchIndexIsStale();
    return result;
  }

  // "Anyone with the link" — any AUTHENTICATED Sandworm user, not a public/
  // anonymous share. The live notebook (YjsGateway) requires a session
  // regardless of visibility; this only changes whether a non-member's
  // session is let in read-only, not whether a session is required at all.
  // See YjsGateway.getRequestData, which synthesizes VIEWER for LINK docs.
  // Distinct from publishDocument: LINK never appears on the community
  // explore/trending feeds, so publishedAt stays null.
  async setDocumentLinkVisibility(
    documentId: string,
    workspaceId: string,
  ): Promise<Document> {
    const document = await this.documentRepository.findOne({
      where: { id: documentId, workspaceId },
      relations: { author: true },
    });

    if (!document) {
      throw new ValidationException(ErrorCode.E003);
    }

    document.publishedAt = null;
    document.visibility = DocumentVisibility.LINK;

    await this.documentRepository.save(document);

    const result = Document.fromEntity(document);
    await this.documentTreeService.emitDocumentUpdate(workspaceId, result);
    this.searchIndexIsStale();
    return result;
  }

  async unpublishDocument(
    documentId: string,
    workspaceId: string,
  ): Promise<Document> {
    const document = await this.documentRepository.findOne({
      where: { id: documentId, workspaceId },
      relations: { author: true },
    });

    if (!document) {
      throw new ValidationException(ErrorCode.E003);
    }

    document.publishedAt = null;
    document.visibility = DocumentVisibility.WORKSPACE;

    await this.documentRepository.save(document);

    const result = Document.fromEntity(document);
    await this.documentTreeService.emitDocumentUpdate(workspaceId, result);
    this.searchIndexIsStale();
    return result;
  }

  async getExploreDocuments(limit = 20, offset = 0,): Promise<Document[]> {
    const documents = await this.documentRepository.find({
      where: {
        visibility: DocumentVisibility.PUBLIC,
        deletedAt: null,
      },
      order: { publishedAt: 'DESC' },
      take: limit,
      skip: offset,
    });

    return documents.map(Document.fromEntity);
  }

  async getFavoriteExploreDocuments(userId: string, limit = 20, offset = 0): Promise<Document[]> {
    const favorites = await this.favoriteRepository.find({
      where: { userId },
    });

    const documentIds = favorites.map((fav) => fav.documentId);
    if (documentIds.length === 0) {
      return [];
    }

    const documents = await this.documentRepository.find({
      where: {
        id: In(documentIds),
        visibility: DocumentVisibility.PUBLIC,
        deletedAt: null,
      },
      order: { publishedAt: 'DESC' },
      take: limit,
      skip: offset,
    });

    return Document.fromEntities(documents);
  }

  async getFeaturedDocuments(limit = 4): Promise<Document[]> {
    const documents = await this.documentRepository.find({
      where: {
        visibility: DocumentVisibility.PUBLIC,
        deletedAt: null,
        featuredDocument: true,
      },
      order: { publishedAt: 'DESC' },
      take: limit,
    });

    return documents.map(Document.fromEntity);
  }

  async getForkedDocuments(userId: string, limit = 20, offset = 0): Promise<Document[]> {
    const forks = await this.forkRepository.find({
      where: { userId },
      relations: ['forkedDocument'],
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });

    return forks
      .map(f => f.forkedDocument)
      .filter(d => d && !d.deletedAt)
      .map(Document.fromEntity);
  }

  async isFavoriteDocument(userId: string | undefined, documentId: string): Promise<boolean> {

    if (!userId) return false;

    const favorite = await this.favoriteRepository.findOne({
      where: { userId, documentId },
    });

    return !!favorite;
  }

  async getTrendingPublishedDocuments(limit = 20, offset = 0): Promise<Document[]> {
    const documents = await this.documentRepository
      .createQueryBuilder('doc')
      .leftJoin('doc.favorites', 'fav')
      .leftJoin(DocumentForkEntity, 'fork', 'fork.source_document_id = doc.id')
      .where('doc.visibility = :visibility', { visibility: DocumentVisibility.PUBLIC })
      .andWhere('doc.deletedAt IS NULL')
      .andWhere('doc.publishedAt IS NOT NULL')
      .addSelect('COUNT(DISTINCT fav.userId) + COUNT(DISTINCT fork.id) * 2', 'score')
      .groupBy('doc.id')
      .orderBy('score', 'DESC')
      .addOrderBy('doc.publishedAt', 'DESC')
      .limit(limit)
      .offset(offset)
      .getMany();

    return documents.map(Document.fromEntity);
  }

  private async findPublishedDocumentEntity(slug: string): Promise<DocumentEntity> {
    const document = await this.documentRepository.findOne({
      where: { slug },
    });

    // A notebook in the trash is not readable by its address, public or unlisted.
    if (!document || document.deletedAt || !document.publishedAt) {
      throw new ValidationException(ErrorCode.E003);
    }

    if (document.visibility === DocumentVisibility.WORKSPACE) {
      throw new ValidationException("Document is not published", ErrorCode.E003);
    }

    return document;
  }

  async getPublishedDocumentBySlug(slug: string): Promise<Document> {
    const document = await this.findPublishedDocumentEntity(slug);
    return Document.fromEntity(document);
  }

  async getPublishedDocumentState(slug: string): Promise<string> {
    const document = await this.findPublishedDocumentEntity(slug);
    const state = await this.yjsDocumentService.getYDocState(document.id, true);

    if (!state) {
      throw new ValidationException(ErrorCode.E003);
    }

    return state;
  }

  async getDocumentForkCount(documentId: string): Promise<number> {
    return this.forkRepository.count({ where: { sourceDocumentId: documentId } });
  }

  async getDocumentFavoriteCount(documentId: string): Promise<number> {
    return this.favoriteRepository.count({ where: { documentId } });
  }

  async getUserPublicDocuments(userId: string, limit: number, offset: number) {
    const user = await this.userRepository.findOneBy({ id: userId });
    if (!user) throw new ValidationException(ErrorCode.E002);

    const documents = await this.documentRepository.find({
      where: { authorId: userId, visibility: DocumentVisibility.PUBLIC, deletedAt: null },
      take: limit,
      skip: offset,
      order: { createdAt: 'DESC' },
    });

    return Document.fromEntities(documents);
  }
}