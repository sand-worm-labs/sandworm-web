import { crc32 } from 'node:zlib';
import { createHash } from 'node:crypto';
import { QdrantClient } from '@qdrant/js-client-rest';
import type { ToolCall } from './agent.ts';

// A workspace's notebooks and every attempt the AI made in them, so past work informs new work.
// The vectors and payloads are kept as they are: changing them would lose what is already stored.
// Searched by hashed words (BM25: Qdrant weighs rare words higher), not by a model.
const COLLECTION = 'notebook_memory_text';
const qdrant = new QdrantClient({ url: process.env.QDRANT_URL ?? 'http://localhost:6333', apiKey: process.env.QDRANT_API_KEY || undefined });
qdrant
  .collectionExists(COLLECTION)
  .then(({ exists }) => exists || qdrant.createCollection(COLLECTION, { sparse_vectors: { text: { modifier: 'idf' } } }))
  .catch(error => console.warn('could not reach Qdrant: memory is off until it can be', error));

const STOPWORDS = new Set(
  'a about all also an and any are as at be been but by can could did do does for from had has have how i if in into is it its just me more most my no not of on one or our out over so some such than that the their them then there these they this to up us was we were what when where which who why will with would you your'.split(' '),
);

// Keeps addresses, tickers and snake_case names whole, and also indexes their parts (tvl_usd -> tvl, usd).
function words(text: string) {
  return (text.toLowerCase().match(/[a-z0-9]+(?:[_.'-][a-z0-9]+)*/g) ?? [])
    .filter(word => !STOPWORDS.has(word) && word.length <= 64)
    .flatMap(word => {
      const parts = word.split(/[_.'-]/);
      return parts.length > 1 ? [word, ...parts.filter(part => part && !STOPWORDS.has(part))] : [word];
    });
}

const sparse = (weights: Map<number, number>) => {
  const indices = [...weights.keys()].sort((a, b) => a - b);
  return { indices, values: indices.map(i => weights.get(i)!) };
};

// A stored text: each word weighted by how often it appears (BM25 with k1 1.2, b 0.75, 120 words a chunk).
function documentVector(text: string) {
  const all = words(text);
  const norm = 1.2 * (0.25 + (0.75 * all.length) / 120);
  const counts = Map.groupBy(all, word => word);
  const weights = new Map<number, number>();
  for (const [word, { length: count }] of counts) {
    const i = crc32(word);
    weights.set(i, (weights.get(i) ?? 0) + (count * 2.2) / (count + norm));
  }
  return sparse(weights);
}

const workspace = (workspaceId: string, ...more: { key: string; match: { value: string } }[]) => ({
  must: [{ key: 'workspace_id', match: { value: workspaceId } }, ...more],
});

/**
 * Past notebooks (best chunk of each, not the one being worked on) and attempts (from every notebook, this one
 * included: what already failed here is what not to repeat) that bear on the request, as prompt text.
 * Memory is a bonus: any failure just means no extra context.
 */
export async function recall(workspaceId: string, documentId: string, question: string) {
  const query = sparse(new Map([...new Set(words(question.slice(0, 1000)))].map(word => [crc32(word), 1])));
  if (!query.indices.length) return '';
  try {
    const { points } = await qdrant.query(COLLECTION, { query, using: 'text', filter: workspace(workspaceId), limit: 30, with_payload: true });
    const best = Math.max(0, ...points.map(p => p.score));
    const hits = points.filter(p => p.score > 0 && p.score >= best * 0.4).map(p => p.payload as Record<string, string>);
    const notebooks = [...new Map(hits.filter(h => h.kind === 'notebook' && h.document_id !== documentId).map(h => [h.document_id, h])).values()].slice(0, 5);
    const attempts = hits.filter(h => h.kind === 'attempt').slice(0, 5);
    const snippet = (text: string, size: number) => text.split(/\s+/).join(' ').slice(0, size);
    return [
      notebooks.length
        ? `Prior research in this workspace that may bear on this request. Build on it: reuse what was already established, do not redo it, and name the notebook you draw on. It can be out of date, so check anything important against fresh data, and read the notebook with get_notebook when you need more of it.\n${notebooks.map(h => `- "${h.title}" (notebook ${h.document_id}): ${snippet(h.text, 500)}`).join('\n')}`
        : '',
      attempts.length
        ? `Earlier attempts in this workspace, and how they went. Repeat what worked. Do not repeat what failed unless the cause is fixed: change the approach.\n${attempts.map(h => `- "${h.title}": ${snippet(h.text, 400)}`).join('\n')}`
        : '',
    ].filter(Boolean).join('\n\n');
  } catch (error) {
    console.warn('could not recall memory', error);
    return '';
  }
}

// Reading tools say nothing about what the AI tried, so only writes (and run results) are remembered.
function attemptText({ name, args, text, isError }: ToolCall) {
  if (/^(get|list|search|read)_/.test(name) && name !== 'get_run_results') return undefined;
  const details = ['type', 'title', 'dataSource', 'dataframeName'].filter(k => args[k]).map(k => `${k}=${args[k]}`);
  if (args.content) details.push(`content=${String(args.content).split(/\s+/).join(' ').slice(0, 600)}`);
  if (!details.length) details.push(JSON.stringify(args).slice(0, 600));
  return { tool: name, worked: !isError, text: `${isError ? 'FAILED' : 'WORKED'}: ${name} ${details.join(' ')}\nResult: ${text.split(/\s+/).join(' ').slice(0, 400)}`.trim() };
}

// Store the notebook (when it changed) and what the AI tried in it, for later chats.
export async function remember(workspaceId: string, documentId: string, notebook: { title?: string; content?: string }, calls: ToolCall[]) {
  const title = notebook.title || 'Untitled notebook';
  const at = { workspace_id: workspaceId, document_id: documentId, title };
  try {
    const content = notebook.content ?? '';
    const hash = createHash('sha256').update(content).digest('hex');
    const scope = workspace(workspaceId, { key: 'kind', match: { value: 'notebook' } }, { key: 'document_id', match: { value: documentId } });
    const { points: [stored] } = await qdrant.scroll(COLLECTION, { filter: scope, limit: 1, with_payload: true });
    if (content.trim() && stored?.payload?.content_hash !== hash) {
      // Paragraphs packed into chunks of about 1500 characters, each led by the title.
      const chunks: string[] = [];
      for (const paragraph of content.split('\n\n').map(p => p.trim()).filter(Boolean)) {
        for (let start = 0; start < paragraph.length; start += 1500) {
          const piece = paragraph.slice(start, start + 1500);
          const last = chunks.at(-1);
          if (last !== undefined && last.length + piece.length + 2 <= 1500) chunks[chunks.length - 1] = `${last}\n\n${piece}`;
          else chunks.push(piece);
        }
      }
      await qdrant.delete(COLLECTION, { filter: scope });
      await qdrant.upsert(COLLECTION, {
        points: chunks.slice(0, 200).map((chunk, n) => ({
          id: crypto.randomUUID(),
          vector: { text: documentVector(`${title}\n\n${chunk}`) },
          payload: { ...at, kind: 'notebook', chunk: n, text: `${title}\n\n${chunk}`, content_hash: hash },
        })),
      });
    }
    const attempts = calls.flatMap(call => attemptText(call) ?? []);
    if (attempts.length) {
      await qdrant.upsert(COLLECTION, {
        points: attempts.map(a => ({ id: crypto.randomUUID(), vector: { text: documentVector(a.text) }, payload: { ...at, kind: 'attempt', ...a } })),
      });
    }
  } catch (error) {
    console.warn(`could not remember notebook ${documentId}`, error);
  }
}
