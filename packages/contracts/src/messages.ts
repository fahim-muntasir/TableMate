import { z } from 'zod';
import { presentationBlocksSchema } from './presentation.js';

/** Mirrors the backend per-turn input bound (A-18 / MAX_INPUT_LENGTH). */
export const MESSAGE_MAX_LENGTH = 2_000;

/**
 * Defensive bound for a projected history or reply message. The agent is
 * instructed to answer briefly, but this keeps a compromised or misconfigured
 * model from producing an unbounded HTTP response.
 */
export const MESSAGE_TEXT_MAX_LENGTH = 16_000;

/**
 * One customer turn. The strict object rejects client-supplied identity,
 * tenant, price, total, and confirmation fields instead of ignoring them.
 */
export const sendMessageBodySchema = z.strictObject({
  message: z.string().trim().min(1).max(MESSAGE_MAX_LENGTH),
});
export type SendMessageBody = z.infer<typeof sendMessageBodySchema>;

/**
 * Public conversation message. Only customer and assistant prose plus optional
 * backend-authored presentation blocks is exposed; tool calls, tool results,
 * provider options, and identifiers stay server-side. Blocks are never accepted
 * on a user message.
 */
export const conversationMessageSchema = z
  .strictObject({
    role: z.enum(['user', 'assistant']),
    text: z.string().trim().min(1).max(MESSAGE_TEXT_MAX_LENGTH),
    blocks: presentationBlocksSchema.optional(),
  })
  .superRefine((message, ctx) => {
    if (message.role === 'user' && message.blocks !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['blocks'],
        message: 'blocks are only allowed on assistant messages',
      });
    }
  });
export type ConversationMessage = z.infer<typeof conversationMessageSchema>;

export const messageReplyDataSchema = z.strictObject({
  message: conversationMessageSchema,
});
export type MessageReplyData = z.infer<typeof messageReplyDataSchema>;

export const messageHistoryDataSchema = z.strictObject({
  messages: z.array(conversationMessageSchema).readonly(),
});
export type MessageHistoryData = z.infer<typeof messageHistoryDataSchema>;
