import { randomUUID } from 'node:crypto';
import { modelMessageSchema, type ModelMessage } from 'ai';
import { UniqueConstraintError } from '../db/errors.js';
import type { MessageRole } from '../generated/prisma/enums.js';
import type {
  ConversationSessionRepository,
  StoredMessage,
  StoredSession,
} from '../repositories/conversation-session.repository.js';

const SESSION_ID_PATTERN =
  /^session_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MESSAGE_ROLES: Record<ModelMessage['role'], MessageRole> = {
  system: 'SYSTEM',
  user: 'USER',
  assistant: 'ASSISTANT',
  tool: 'TOOL',
};

export interface ConversationSession {
  readonly sessionId: string;
  readonly messages: readonly ModelMessage[];
  /**
   * Optional presentation metadata aligned by index with `messages`. Absent
   * when no stored message carries presentation blocks.
   */
  readonly presentations?: readonly (unknown | null)[];
}

export interface ConversationSessionStoreOptions {
  readonly repository: ConversationSessionRepository;
  /** Returns the UUID portion of an ID. Injectable to keep tests deterministic. */
  readonly createId?: (() => string) | undefined;
}

export type MessagePresentations = readonly (unknown | null)[];

export interface ConversationSessionStore {
  createSession(customerId?: string | null): Promise<ConversationSession>;
  getSession(sessionId: string): Promise<ConversationSession>;
  appendMessages(
    sessionId: string,
    messages: readonly ModelMessage[],
    presentations?: MessagePresentations,
  ): Promise<void>;
  updateSession(
    sessionId: string,
    messages: readonly ModelMessage[],
    presentations?: MessagePresentations,
  ): Promise<ConversationSession>;
  clearSession(sessionId: string): Promise<boolean>;
}

export class InvalidSessionIdError extends Error {
  constructor() {
    super('The session ID is invalid.');
    this.name = 'InvalidSessionIdError';
  }
}

export class SessionNotFoundError extends Error {
  constructor() {
    super('The conversation session was not found.');
    this.name = 'SessionNotFoundError';
  }
}

export class SessionIdCollisionError extends Error {
  constructor() {
    super('A conversation session with the generated ID already exists.');
    this.name = 'SessionIdCollisionError';
  }
}

function toStoredMessages(
  messages: readonly ModelMessage[],
  presentations: MessagePresentations | undefined,
): StoredMessage[] {
  if (presentations !== undefined) {
    if (presentations.length !== messages.length) {
      throw new Error('Presentations must align with messages.');
    }
    presentations.forEach((presentation, index) => {
      if (
        presentation !== null &&
        presentation !== undefined &&
        messages[index]?.role !== 'assistant'
      ) {
        throw new Error('Presentations are only allowed on assistant messages.');
      }
    });
  }

  return messages.map((message, index) => ({
    role: MESSAGE_ROLES[message.role],
    payload: message,
    presentation: presentations?.[index] ?? null,
  }));
}

function optionalPresentations(
  presentations: readonly unknown[],
): readonly (unknown | null)[] | undefined {
  return presentations.some((presentation) => presentation !== null)
    ? presentations.map((presentation) => presentation ?? null)
    : undefined;
}

class PersistentConversationSessionStore implements ConversationSessionStore {
  readonly #repository: ConversationSessionRepository;
  readonly #createId: () => string;

  constructor({ repository, createId }: ConversationSessionStoreOptions) {
    this.#repository = repository;
    this.#createId = createId ?? randomUUID;
  }

  async createSession(customerId: string | null = null): Promise<ConversationSession> {
    const sessionId = `session_${this.#createId()}`;
    this.#assertSessionId(sessionId);

    try {
      const record = await this.#repository.createSession({ sessionId, customerId });
      return this.#toSession(record);
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        if (error.fields.includes('customerId')) {
          throw error;
        }
        throw new SessionIdCollisionError();
      }
      throw error;
    }
  }

  async getSession(sessionId: string): Promise<ConversationSession> {
    this.#assertSessionId(sessionId);
    const record = await this.#repository.findSession(sessionId);

    if (record === null || record.status !== 'ACTIVE') {
      throw new SessionNotFoundError();
    }

    return this.#toSession(record);
  }

  async appendMessages(
    sessionId: string,
    messages: readonly ModelMessage[],
    presentations?: MessagePresentations,
  ): Promise<void> {
    this.#assertSessionId(sessionId);
    const validatedMessages = modelMessageSchema.array().parse(messages);
    const storedMessages = toStoredMessages(validatedMessages, presentations);

    if (storedMessages.length === 0) {
      return;
    }

    const appended = await this.#repository.appendMessages(
      sessionId,
      storedMessages,
    );

    if (!appended) {
      throw new SessionNotFoundError();
    }
  }

  async updateSession(
    sessionId: string,
    messages: readonly ModelMessage[],
    presentations?: MessagePresentations,
  ): Promise<ConversationSession> {
    this.#assertSessionId(sessionId);
    const validatedMessages = modelMessageSchema.array().parse(messages);
    const storedMessages = toStoredMessages(validatedMessages, presentations);
    const replaced = await this.#repository.replaceMessages(
      sessionId,
      storedMessages,
    );

    if (!replaced) {
      throw new SessionNotFoundError();
    }

    const storedPresentations = optionalPresentations(
      storedMessages.map((message) => message.presentation),
    );
    return {
      sessionId,
      messages: validatedMessages,
      ...(storedPresentations === undefined
        ? {}
        : { presentations: storedPresentations }),
    };
  }

  /** Removes a session and its conversation history. Returns false if unknown. */
  async clearSession(sessionId: string): Promise<boolean> {
    this.#assertSessionId(sessionId);
    return this.#repository.deleteSession(sessionId);
  }

  #assertSessionId(sessionId: string): void {
    if (typeof sessionId !== 'string' || !SESSION_ID_PATTERN.test(sessionId)) {
      throw new InvalidSessionIdError();
    }
  }

  #toSession(record: StoredSession): ConversationSession {
    const presentations = optionalPresentations(
      record.messages.map((message) => message.presentation ?? null),
    );
    return {
      sessionId: record.sessionId,
      messages: modelMessageSchema.array().parse(
        record.messages.map((message) => message.payload),
      ),
      ...(presentations === undefined ? {} : { presentations }),
    };
  }
}

export function createConversationSessionStore(
  options: ConversationSessionStoreOptions,
): ConversationSessionStore {
  return new PersistentConversationSessionStore(options);
}
