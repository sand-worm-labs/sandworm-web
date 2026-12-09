import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as Y from 'yjs';
import { docToMarkdown } from '@sandworm/editor';
import { DocumentEntity } from '@sandworm/postgresql-typeorm';
import { WorkspaceService } from '@/features/workspace/service/workspace.service';
import { YjsDocumentService } from '@/features/collaboration/yjs/yjs-document.service';

const PROMPT = `You read a published onchain analytics notebook. Suggest the three investigations a reader would most want to run next with onchain data, following the trail the notebook opens: who is behind it, where the money went, what else the same wallets or people were involved in, how it compares to similar cases.
Each is one question, at most 90 characters, specific to this notebook (name the protocol, token or event). No numbering.
Answer with a JSON array of three strings and nothing else.`;

// "Dig deeper": the investigations a reader of a published notebook is offered
// next. Written once when the notebook is published, by the author's own AI
// model, and kept on the document, so reading costs nothing. A workspace
// without an AI key, or an answer that isn't three questions, leaves none.
@Injectable()
export class DigDeeperService {
  private readonly logger = new Logger(DigDeeperService.name);

  constructor(
    @InjectRepository(DocumentEntity)
    private readonly documents: Repository<DocumentEntity>,
    private readonly yjsDocumentService: YjsDocumentService,
    @Inject(forwardRef(() => WorkspaceService))
    private readonly workspaceService: WorkspaceService,
  ) {}

  async write(documentId: string, workspaceId: string): Promise<void> {
    const state = await this.yjsDocumentService.getYDocState(documentId, false);
    if (!state) return;
    const ydoc = new Y.Doc();
    Y.applyUpdate(ydoc, Buffer.from(state, 'base64'));
    const notebook = docToMarkdown(ydoc).slice(0, 12_000);
    ydoc.destroy();

    const [apiKey, workspace] = await Promise.all([
      this.workspaceService.getWorkspaceAiKey(workspaceId),
      this.workspaceService.getWorkspaceById(workspaceId),
    ]);
    if (!apiKey || !notebook.trim()) return;

    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: workspace.assistantModel,
        messages: [
          { role: 'system', content: PROMPT },
          { role: 'user', content: notebook },
        ],
      }),
    });
    if (!res.ok) {
      this.logger.warn(`Dig deeper: the model answered ${res.status} for ${documentId}`);
      return;
    }
    const answer = ((await res.json()) as { choices?: { message?: { content?: string } }[] }).choices?.[0]?.message?.content ?? '';
    const questions = parseQuestions(answer);
    if (questions.length) await this.documents.update(documentId, { digDeeper: questions });
  }
}

// The first JSON array in the answer, kept to three short, non-empty strings
export function parseQuestions(answer: string): string[] {
  const array = answer.match(/\[[\s\S]*\]/)?.[0];
  if (!array) return [];
  try {
    const parsed: unknown = JSON.parse(array);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((q): q is string => typeof q === 'string')
      .map(q => q.trim())
      .filter(q => q.length > 0 && q.length <= 120)
      .slice(0, 3);
  } catch {
    return [];
  }
}
