// features/collaboration/yjs/executor/doc-executor.ts
import * as Y from 'yjs';
import PQueue from 'p-queue';
import { Logger } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import {
  ExecutionQueue,
  ExecutionQueueBatch,
  ExecutionQueueItem,
  isPythonBlock,
  isSQLBlock,
  isVisualizationV2Block,
  isDateInputBlock,
  isDropdownInputBlock,
  isTextInputBlock,
  isPivotTableBlock,
  isPowerToolboxBlock,
  getSQLAttributes,
  YBlock,
} from '@sandworm/editor';
import { DATA_SOURCE_QUERY_ENGINE, exhaustiveCheck, type DataSourceId, type Output } from '@sandworm/types';
import { LockService } from '@/infrastructure/lock/lock.services';
import { PythonBlockExecutorService } from '@/features/block-executor/services/executors/python-block-executor.service';
import { SqlBlockExecutorService } from '@/features/block-executor/services/executors/sql-block-executor.service';
import { VisualizationBlockExecutorService } from '@/features/block-executor/services/executors/visualization-block-executor.service';
import { InputBlockExecutorService } from '@/features/block-executor/services/executors/input-block-executor.service';
import { DateInputBlockExecutorService } from '@/features/block-executor/services/executors/date-input-block-executor.service';
import { DropdownInputBlockExecutorService } from '@/features/block-executor/services/executors/dropdown-input-block-executor.service';
import { PivotTableBlockExecutorService } from '@/features/block-executor/services/executors/pivot-table-block-executor.service';
import { PowerToolboxBlockExecutorService } from '@/features/block-executor/services/executors/power-toolbox-block-executor.service';
import { DocumentContext, ExecutionContext } from '@/features/block-executor/interfaces';
import { OUT_OF_COMPUTE_ERROR, type ComputeService } from '@/features/compute/compute.service';
import type { QueryEngine } from '@/features/compute/config/compute-config.type';

// The kinds of work that run a person's code or queries, and so spend the workspace's credits. Paging through results,
// saving an input and the like stay free, so a workspace out of credits can still read its notebooks.
const CHARGED = new Set(['python', 'sql', 'visualization-v2', 'pivot-table', 'power-toolbox']);

export interface DocExecutorServices {
  python: PythonBlockExecutorService;
  sql: SqlBlockExecutorService;
  visualization: VisualizationBlockExecutorService;
  input: InputBlockExecutorService;
  dateInput: DateInputBlockExecutorService;
  dropdownInput: DropdownInputBlockExecutorService;
  pivotTable: PivotTableBlockExecutorService;
  powerToolbox: PowerToolboxBlockExecutorService;
  lock: LockService;
  compute?: ComputeService;
  // Live notebooks execute in the browser, so no server executor runs them.
  runsInBrowser?: () => Promise<boolean>;
}

export class DocExecutor {
  private readonly id = uuidv4();
  private readonly logger = new Logger(DocExecutor.name);
  private isRunning = false;
  private currentExecution: Promise<void> | null = null;
  private readonly queue: ExecutionQueue;

  constructor(
    private readonly docId: string,
    private readonly workspaceId: string,
    private readonly documentId: string,
    private readonly ydoc: Y.Doc,
    private readonly blocks: Y.Map<YBlock>,
    private readonly dataframes: Y.Map<any>,
    private readonly services: DocExecutorServices,
    // Shared by every notebook's executor, so only so many cells run at once
    // across the whole API. A cell waiting for a slot stays 'enqueued'.
    private readonly slots: PQueue = new PQueue(),
  ) {
    this.queue = ExecutionQueue.fromYjs(ydoc);
  }

  start(): void {
    this.isRunning = true;
    this.runLoop();
  }

  // Browser notebooks are run by their users' browsers. Checked per batch,
  // since a notebook's runtime can be changed while it's open.
  private async runsInBrowser(): Promise<boolean> {
    try {
      return (await this.services.runsInBrowser?.()) ?? false;
    } catch (err) {
      this.logger.error({ docId: this.docId, err }, 'Could not read notebook runtime');
      return false;
    }
  }

  async stop(): Promise<void> {
    this.isRunning = false;
    await this.currentExecution;
  }

  isIdle(): boolean {
    return this.currentExecution === null;
  }

  private buildContext(): ExecutionContext {
    return {
      sessionId: this.docId,
      workspaceId: this.workspaceId,
      documentId: this.documentId,
    };
  }

  private buildDocContext(): DocumentContext {
    return {
      blocks: this.blocks,
      dataframes: this.dataframes,
      execution: this.buildContext(),
    };
  }

  private async runLoop(): Promise<void> {
    try {
      await this.services.lock.acquireLock(
        `executor:${this.docId}`,
        () => new Promise<void>(async (resolve, reject) => {
          if (!this.isRunning) {
            resolve();
            return;
          }

          const tick = async () => {
            try {
              if (!this.isRunning) {
                resolve();
                return;
              }

              const batch = this.queue.getCurrentBatch();
              if (!batch) {
                setTimeout(() => tick(), 500);
                return;
              }

              if (await this.runsInBrowser()) {
                setTimeout(() => tick(), 1000);
                return;
              }

              this.currentExecution = this.processBatch(batch);
              await this.currentExecution;
              this.currentExecution = null;

              if (this.isRunning) {
                setTimeout(() => tick(), 0);
              }
            } catch (err) {
              reject(err);
            }
          };

          tick();
        }),
      );
    } catch (err) {
      this.logger.error(
        { docId: this.docId, workspaceId: this.workspaceId, err },
        'Executor loop error, retrying in 2s',
      );
      setTimeout(() => this.runLoop(), 2000);
    }
  }

  // The engine a SQL cell's query runs on; null for every other cell, which runs Python
  private engineOf(item: ExecutionQueueItem): QueryEngine | null {
    const block = this.blocks.get(item.getBlockId());
    if (!block || !isSQLBlock(block)) return null;
    return DATA_SOURCE_QUERY_ENGINE[getSQLAttributes(block, this.blocks).dataSourceId as DataSourceId] ?? 'duckdb';
  }

  // What a cell that just ran costs. A query costs its engine's price, but only once it reached the engine: a result or the
  // engine's own error. One stopped before it (a bad name, the plan check, an abort) is free. Any other cell costs its
  // seconds of Python.
  private costOf(compute: ComputeService, item: ExecutionQueueItem, engine: QueryEngine | null, seconds: number): number {
    if (!engine) return compute.costOf(null, seconds);
    const block = this.blocks.get(item.getBlockId());
    const reached = !!block && isSQLBlock(block) && ['success', 'syntax-error'].includes(block.getAttribute('result')?.type ?? '');
    return reached ? compute.costOf(engine, seconds) : 0;
  }

  private async processBatch(batch: ExecutionQueueBatch): Promise<void> {
    const current = batch.getCurrent();
    if (!current) {
      this.queue.advance();
      return;
    }

    const status = current.getStatus();
    switch (status._tag) {
      case 'running':
      case 'enqueued': {
        const compute = CHARGED.has(current.getMetadata()._tag) ? this.services.compute : undefined;
        // Python and DuckDB can run on base credits; every other query needs paid ones
        const engine = this.engineOf(current);
        const onBase = engine === null || engine === 'duckdb';
        if (compute) {
          const balance = await compute.balance(this.workspaceId);
          if (!compute.canRun(balance, onBase)) {
            this.markError(
              current,
              OUT_OF_COMPUTE_ERROR,
              onBase
                ? `This workspace has used its credits for the month. They renew on ${balance.resetsAt.toISOString().slice(0, 10)}; buy more in Settings > Credits.`
                : 'This query needs paid credits: base credits only pay for Python and DuckDB. Buy credits in Settings > Credits, or upgrade in Settings > Plan.',
            );
            break;
          }
        }

        // The time limit starts once the cell holds a slot, not while it waits, and so does the compute it uses.
        await this.slots.add(async () => {
          const timeout = this.startItemTimeout(batch, current);
          const startedAt = Date.now();
          try {
            await this.executeItem(current);
          } finally {
            timeout.stop();
            await compute?.spend(this.workspaceId, this.costOf(compute, current, engine, (Date.now() - startedAt) / 1000), onBase).catch(err =>
              this.logger.error({ docId: this.docId, workspaceId: this.workspaceId, err }, 'Could not record compute used'),
            );
          }
          if (timeout.fired() && current.getCompleteStatus() === 'aborted') {
            this.markError(
              current,
              'TimeoutError',
              `Stopped after running for ${Math.round(timeout.ms / 1000)} seconds, the time limit for a cell in an unattended run`,
            );
          }
        });
        break;
      }
      case 'completed':
        break;
      case 'unknown':
      case 'aborting':
        current.setCompleted('aborted');
        break;
      default:
        exhaustiveCheck(status);
    }

    // safety net - prevent infinite loop
    if (current.getCompleteStatus() === null) {
      this.logger.error(
        { docId: this.docId, blockId: current.getBlockId() },
        'Item did not complete, forcing error',
      );
      current.setCompleted('error');
    }
  }

  // Batches started through the API carry a per-item time limit: nobody is
  // watching them, so a cell that never returns would otherwise hold this
  // notebook's queue forever. Aborting goes through the same path as a user
  // pressing stop.
  private startItemTimeout(
    batch: ExecutionQueueBatch,
    item: ExecutionQueueItem,
  ): { ms: number; fired: () => boolean; stop: () => void } {
    const ms = batch.getItemTimeoutMs();
    if (ms === null) {
      return { ms: 0, fired: () => false, stop: () => {} };
    }

    let fired = false;
    const timer = setTimeout(() => {
      if (item.getCompleteStatus() !== null) {
        return;
      }
      fired = true;
      this.logger.warn(
        { docId: this.docId, blockId: item.getBlockId(), timeoutMs: ms },
        'Item exceeded its time limit, aborting',
      );
      item.setAborting();
    }, ms);

    return { ms, fired: () => fired, stop: () => clearTimeout(timer) };
  }

  // A cell that was cut off (time limit) or never ran (out of compute) leaves no trace once its batch is gone. Whoever
  // reads the notebook later, in the editor or through the API, needs to see why, so the reason is stored as its error.
  private markError(item: ExecutionQueueItem, ename: string, message: string): void {
    const block = this.blocks.get(item.getBlockId());
    if (!block) {
      item.setCompleted('error');
      return;
    }

    const now = new Date().toISOString();
    const error: Output = { type: 'error', ename, evalue: message, traceback: [] };

    this.ydoc.transact(() => {
      if (isPythonBlock(block)) {
        block.setAttribute('result', [...(block.getAttribute('result') ?? []), error]);
        block.setAttribute('lastQuery', block.getAttribute('source')?.toJSON() ?? '');
        block.setAttribute('lastQueryTime', now);
      } else if (isPowerToolboxBlock(block)) {
        block.setAttribute('result', [...(block.getAttribute('result') ?? []), error]);
        block.setAttribute('executedAt', now);
      } else if (isSQLBlock(block)) {
        block.setAttribute('result', { type: 'abort-error', message });
      }
      item.setCompleted('error');
    });
  }

  private async executeItem(item: ExecutionQueueItem): Promise<void> {
    item.setRunning();

    const block = this.blocks.get(item.getBlockId());
    if (!block) {
      this.logger.error({ blockId: item.getBlockId() }, 'Block not found');
      item.setCompleted('error');
      return;
    }

    const ctx = this.buildContext();
    const docCtx = this.buildDocContext();
    const metadata = item.getMetadata();

    try {
      switch (metadata._tag) {
        case 'python': {
          if (!isPythonBlock(block)) { item.setCompleted('error'); return; }
          await this.services.python.run(ctx, item, block, docCtx, metadata);
          break;
        }
        case 'sql': {
          if (!isSQLBlock(block)) { item.setCompleted('error'); return; }
          await this.services.sql.run(item, block, docCtx, metadata);
          break;
        }
        case 'sql-load-page': {
          if (!isSQLBlock(block)) { item.setCompleted('error'); return; }
          await this.services.sql.loadPage(ctx, item, block, docCtx);
          break;
        }
        case 'sql-rename-dataframe': {
          if (!isSQLBlock(block)) { item.setCompleted('error'); return; }
          await this.services.sql.renameDataframe(ctx, item, block, docCtx);
          break;
        }
        case 'visualization':
          break;
        case 'writeback':
          break;
        case 'visualization-v2': {
          if (!isVisualizationV2Block(block)) { item.setCompleted('error'); return; }
          await this.services.visualization.run(ctx, item, block, docCtx);
          break;
        }
        case 'text-input-save-value': {
          if (!isTextInputBlock(block)) { item.setCompleted('error'); return; }
          await this.services.input.saveTextValue(ctx, item, block, docCtx);
          break;
        }
        case 'text-input-rename-variable': {
          if (!isTextInputBlock(block)) { item.setCompleted('error'); return; }
          await this.services.input.renameTextVariable(ctx, item, block, docCtx);
          break;
        }
        case 'date-input': {
          if (!isDateInputBlock(block)) { item.setCompleted('error'); return; }
          await this.services.dateInput.save(ctx, item, block, docCtx);
          break;
        }
        case 'dropdown-input-save-value': {
          if (!isDropdownInputBlock(block)) { item.setCompleted('error'); return; }
          await this.services.dropdownInput.saveValue(ctx, item, block, docCtx);
          break;
        }
        case 'dropdown-input-rename-variable': {
          if (!isDropdownInputBlock(block)) { item.setCompleted('error'); return; }
          await this.services.dropdownInput.renameVariable(ctx, item, block, docCtx);
          break;
        }
        case 'pivot-table': {
          if (!isPivotTableBlock(block)) { item.setCompleted('error'); return; }
          await this.services.pivotTable.run(ctx, item, block, docCtx);
          break;
        }
        case 'pivot-table-load-page': {
          if (!isPivotTableBlock(block)) { item.setCompleted('error'); return; }
          await this.services.pivotTable.loadPage(ctx, item, block, docCtx);
          break;
        }
        case 'power-toolbox': {
          if (!isPowerToolboxBlock(block)) { item.setCompleted('error'); return; }
          await this.services.powerToolbox.run(ctx, item, block, docCtx);
          break;
        }
        case 'noop':
          item.setCompleted('success');
          break;
        default:
          exhaustiveCheck(metadata);
      }
    } catch (err) {
      this.logger.error(
        { docId: this.docId, blockId: item.getBlockId(), err },
        'Unhandled error in executeItem',
      );
      item.setCompleted('error');
    }
  }
}