import { createTool } from '@mastra/core/tools';
import { z } from 'zod';

// Questions put to the user as the follow-up card the web chat shows (FollowUpCard), for a request too unclear to start on.
const followUp = z.object({
  message: z.string().describe('One short line on why you are asking.'),
  questions: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
        input_type: z.enum(['option', 'select', 'text']).describe('option: a few buttons; select: a dropdown for many choices; text: typed.'),
        options: z.array(z.object({ value: z.string(), label: z.string(), free_text: z.boolean().optional() })).optional(),
        placeholder: z.string().optional(),
      }),
    )
    .min(1)
    .max(4),
});

export type FollowUp = z.infer<typeof followUp>;

/// The tool for one turn, keeping what it asked in `asked.followUp`.
export const askUserTool = (asked: { followUp?: FollowUp }) =>
  createTool({
    id: 'ask_user',
    description:
      'Ask the user one to four questions, shown as a card they answer with buttons or text. Use it only when the request is too unclear to start on (which chain, token, protocol or period); never to ask permission for work they asked for.',
    inputSchema: followUp,
    execute: async input => {
      asked.followUp = input;
      return "Asked. End your turn now with one short line, and don't answer the questions yourself.";
    },
  });
