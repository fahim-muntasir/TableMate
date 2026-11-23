import { randomUUID } from 'node:crypto';
import { modelMessageSchema, type ModelMessage } from 'ai';

const SESSION_ID_PATTERN =
  /^session_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ConversationSession {
  readonly sessionId: string;
  readonly messages: readonly ModelMessage[];
}

export interface ConversationSessionStoreOptions {
  /** Returns the UUID portion of an ID. Injectable to keep tests deterministic. */
  readonly createId?: (() => string) | undefined;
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

/**
 * Process-local conversation history. The API is storage-provider independent;
 * returned records are parsed copies so callers cannot mutate stored history.
 */
export class ConversationSessionStore {
  readonly #sessions = new Map<string, ConversationSession>();
  readonly #createId: () => string;

  constructor({ createId }: ConversationSessionStoreOptions = {}) {
    this.#createId = createId ?? randomUUID;
  }

  createSession(): ConversationSession {
    const sessionId = `session_${this.#createId()}`;
    this.#assertSessionId(sessionId);

    if (this.#sessions.has(sessionId)) {
      throw new SessionIdCollisionError();
    }

    const session = { sessionId, messages: [] } satisfies ConversationSession;
    this.#sessions.set(sessionId, session);
    return this.#copySession(session);
  }

  getSession(sessionId: string): ConversationSession {
    this.#assertSessionId(sessionId);
    const session = this.#sessions.get(sessionId);

    if (session === undefined) {
      throw new SessionNotFoundError();
    }

    return this.#copySession(session);
  }

  updateSession(
    sessionId: string,
    messages: readonly ModelMessage[],
  ): ConversationSession {
    this.#assertSessionId(sessionId);
    const existing = this.#sessions.get(sessionId);

    if (existing === undefined) {
      throw new SessionNotFoundError();
    }

    const validatedMessages = modelMessageSchema.array().parse(messages);
    const updated = { sessionId, messages: validatedMessages } satisfies ConversationSession;
    this.#sessions.set(sessionId, updated);
    return this.#copySession(updated);
  }

  /** Removes a session and its conversation history. Returns false if unknown. */
  clearSession(sessionId: string): boolean {
    this.#assertSessionId(sessionId);
    return this.#sessions.delete(sessionId);
  }

  #assertSessionId(sessionId: string): void {
    if (typeof sessionId !== 'string' || !SESSION_ID_PATTERN.test(sessionId)) {
      throw new InvalidSessionIdError();
    }
  }

  #copySession(session: ConversationSession): ConversationSession {
    return {
      sessionId: session.sessionId,
      messages: modelMessageSchema.array().parse(session.messages),
    };
  }
}

export function createConversationSessionStore(
  options?: ConversationSessionStoreOptions,
): ConversationSessionStore {
  return new ConversationSessionStore(options);
}
