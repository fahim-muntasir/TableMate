import {
  presentationBlocksSchema,
  type PresentationBlock,
} from '../domain/presentation.js';
import {
  SessionNotFoundError,
  type ConversationSession,
  type ConversationSessionStore,
} from '../session/conversation-session-store.js';

export type ConversationHistoryRole = 'user' | 'assistant';

export interface ConversationHistoryMessage {
  readonly role: ConversationHistoryRole;
  readonly text: string;
  readonly blocks?: readonly PresentationBlock[];
}

export interface ConversationHistoryService {
  /**
   * Returns customer-facing prose for one session. A missing session is not an
   * error for a read route; `null` lets the adapter return an empty history.
   */
  getHistory(
    sessionId: string,
  ): Promise<readonly ConversationHistoryMessage[] | null>;
}

export interface ConversationHistoryServiceOptions {
  readonly sessionStore: Pick<ConversationSessionStore, 'getSession'>;
}

/**
 * Extracts text from an AI SDK message part without importing the AI SDK into
 * the service layer. Tool calls, tool results, reasoning, files, images, and
 * provider options are deliberately ignored.
 */
function textFromPart(part: unknown): string | undefined {
  if (typeof part !== 'object' || part === null) {
    return undefined;
  }

  const record = part as { type?: unknown; text?: unknown };
  if (record.type !== 'text' || typeof record.text !== 'string') {
    return undefined;
  }

  return record.text;
}

function textFromContent(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }

  if (!Array.isArray(content)) {
    return '';
  }

  const parts: string[] = [];
  for (const part of content) {
    const text = textFromPart(part);
    if (text !== undefined) {
      parts.push(text);
    }
  }

  return parts.join('\n');
}

/**
 * Projects stored model messages onto the public conversation shape. Only user
 * and assistant text survives; internal tool payloads and identifiers never
 * cross this boundary.
 */
function parseBlocks(
  presentation: unknown,
): readonly PresentationBlock[] | undefined {
  if (presentation === null || presentation === undefined) {
    return undefined;
  }

  const parsed = presentationBlocksSchema.safeParse(presentation);
  return parsed.success ? parsed.data : undefined;
}

export function projectConversationHistory(
  messages: ConversationSession['messages'],
  presentations?: ConversationSession['presentations'],
): readonly ConversationHistoryMessage[] {
  const projected: ConversationHistoryMessage[] = [];

  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    if (message === undefined) {
      continue;
    }
    if (message.role !== 'user' && message.role !== 'assistant') {
      continue;
    }

    const text = textFromContent(message.content).trim();
    if (text.length === 0) {
      continue;
    }

    const blocks =
      message.role === 'assistant'
        ? parseBlocks(presentations?.[index])
        : undefined;
    projected.push({
      role: message.role,
      text,
      ...(blocks === undefined ? {} : { blocks }),
    });
  }

  return projected;
}

export function createConversationHistoryService({
  sessionStore,
}: ConversationHistoryServiceOptions): ConversationHistoryService {
  return {
    async getHistory(sessionId) {
      try {
        const session = await sessionStore.getSession(sessionId);
        return projectConversationHistory(
          session.messages,
          session.presentations,
        );
      } catch (error) {
        if (error instanceof SessionNotFoundError) {
          return null;
        }
        throw error;
      }
    },
  };
}
