import { Redis } from 'ioredis';
import type { FollowUp } from './ask-user.ts';

// Claude-Messages-style job events on Redis, which the API's job listener relays to the chat and saves.
export const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');

export const isCancelled = async (jobId: string) => (await redis.get(`cancel_job:${jobId}`)) !== null;

// One job per user message. One still running for an earlier message is told to stop.
export async function startJob(chatId: string, jobId: string) {
  const previous = await redis.get(`active_job:${chatId}`);
  if (previous && previous !== jobId) await redis.set(`cancel_job:${previous}`, '1', 'EX', 300);
  await redis.set(`active_job:${chatId}`, jobId, 'EX', 300);
}

export async function endJob(chatId: string, jobId: string) {
  if ((await redis.get(`active_job:${chatId}`)) === jobId) await redis.del(`active_job:${chatId}`);
  await redis.del(`cancel_job:${jobId}`);
}

export function jobStream(jobId: string, chatId: string) {
  let next = 0;
  let textIndex: number | undefined;
  const emit = async (event: Record<string, unknown>) => {
    const payload = JSON.stringify({ ...event, chat_id: chatId });
    const key = `ai:job:${jobId}`;
    await redis.multi().rpush(`${key}:events`, payload).expire(`${key}:events`, 3600).publish(key, payload).exec();
  };
  const block = async (content_block: Record<string, unknown>, delta: Record<string, unknown>) => {
    const index = next++;
    await emit({ type: 'content_block_start', index, content_block });
    await emit({ type: 'content_block_delta', index, delta });
    await emit({ type: 'content_block_stop', index });
  };

  return {
    start: () => emit({ type: 'message_start', message: { id: jobId, chat_id: chatId } }),
    thinking: (thinking: string, duration_ms: number) =>
      block({ type: 'thinking', thinking: '' }, { type: 'thinking_delta', thinking, duration_ms }),
    cell: (action: 'created' | 'edited', cell: { id: string; kind?: string; title?: string }, args: Record<string, unknown>) => {
      const ids = { block_id: cell.id, block_type: cell.kind ?? '', block_title: cell.title ?? args.title ?? '' };
      return block(
        { type: 'block_action', action: 'generating', ...ids },
        {
          type: 'block_action_delta',
          action,
          ...ids,
          content: args.content ?? '',
          data_source: args.dataSource ?? null,
          dataframe_name: args.dataframeName ?? null,
        },
      );
    },
    async text(text: string) {
      if (textIndex === undefined) {
        textIndex = next++;
        await emit({ type: 'content_block_start', index: textIndex, content_block: { type: 'text', text: '' } });
      }
      await emit({ type: 'content_block_delta', index: textIndex, delta: { type: 'text_delta', text } });
    },
    async stop(follow_up?: FollowUp) {
      if (textIndex !== undefined) await emit({ type: 'content_block_stop', index: textIndex });
      await emit({ type: 'message_delta', delta: { stop_reason: 'end_turn', follow_up } });
      await emit({ type: 'message_stop' });
    },
    error: (message: string) => emit({ type: 'error', error: { type: 'error', message } }),
  };
}
