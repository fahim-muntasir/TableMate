import { UniqueConstraintError } from '../../src/db/errors.js';
import type { SessionStatus } from '../../src/generated/prisma/enums.js';
import type {
  CustomerRecord,
  CustomerRepository,
} from '../../src/repositories/customer.repository.js';
import type {
  ActiveSessionMetadata,
  ConversationSessionRepository,
  CreateSessionInput,
  StoredMessage,
  StoredSession,
} from '../../src/repositories/conversation-session.repository.js';

interface MutableSession {
  sessionId: string;
  customerId: string | null;
  status: SessionStatus;
  messages: StoredMessage[];
  createdAt: Date;
  lastActivityAt: Date;
}

function copyMessage(message: StoredMessage): StoredMessage {
  return {
    role: message.role,
    payload: structuredClone(message.payload),
    presentation:
      message.presentation === null || message.presentation === undefined
        ? null
        : structuredClone(message.presentation),
  };
}

function copySession(session: MutableSession): StoredSession {
  return {
    sessionId: session.sessionId,
    customerId: session.customerId,
    status: session.status,
    messages: session.messages.map(copyMessage),
  };
}

export interface InMemorySessionRepository extends ConversationSessionRepository {
  readonly sessions: Map<string, MutableSession>;
  /** Synchronous setup for tests that only need a ready session. */
  seedSession(sessionId: string, customerId?: string | null): void;
}

export interface InMemorySessionRepositoryOptions {
  readonly now?: () => Date;
}

/** Deterministic repository double that mirrors the production constraints. */
export function createInMemorySessionRepository(
  options: InMemorySessionRepositoryOptions = {},
): InMemorySessionRepository {
  const sessions = new Map<string, MutableSession>();
  const now = options.now ?? (() => new Date());

  function findActive(customerId: string): MutableSession | undefined {
    return [...sessions.values()].find(
      (session) =>
        session.customerId === customerId && session.status === 'ACTIVE',
    );
  }

  return {
    sessions,

    seedSession(sessionId, customerId = null) {
      const timestamp = now();
      sessions.set(sessionId, {
        sessionId,
        customerId,
        status: 'ACTIVE',
        messages: [],
        createdAt: timestamp,
        lastActivityAt: timestamp,
      });
    },

    async createSession({ sessionId, customerId = null }: CreateSessionInput) {
      if (sessions.has(sessionId)) {
        throw new UniqueConstraintError(['id']);
      }

      if (customerId !== null && findActive(customerId) !== undefined) {
        throw new UniqueConstraintError(['customerId']);
      }

      const timestamp = now();
      const session: MutableSession = {
        sessionId,
        customerId,
        status: 'ACTIVE',
        messages: [],
        createdAt: timestamp,
        lastActivityAt: timestamp,
      };
      sessions.set(sessionId, session);
      return copySession(session);
    },

    async findSession(sessionId) {
      const session = sessions.get(sessionId);
      return session === undefined ? null : copySession(session);
    },

    async findActiveSessionIdByCustomer(customerId) {
      return findActive(customerId)?.sessionId ?? null;
    },

    async findActiveSessionMetadataByCustomer(
      customerId,
    ): Promise<ActiveSessionMetadata | null> {
      const session = findActive(customerId);
      if (session === undefined) {
        return null;
      }

      return {
        sessionId: session.sessionId,
        createdAt: new Date(session.createdAt),
        lastActivityAt: new Date(session.lastActivityAt),
      };
    },

    async appendMessages(sessionId, messages) {
      const session = sessions.get(sessionId);
      if (session === undefined || session.status !== 'ACTIVE') {
        return false;
      }

      session.messages.push(...messages.map(copyMessage));
      session.lastActivityAt = now();
      return true;
    },

    async replaceMessages(sessionId, messages) {
      const session = sessions.get(sessionId);
      if (session === undefined || session.status !== 'ACTIVE') {
        return false;
      }

      session.messages = messages.map(copyMessage);
      session.lastActivityAt = now();
      return true;
    },

    async deleteSession(sessionId) {
      return sessions.delete(sessionId);
    },
  };
}

export interface InMemoryCustomerRepository extends CustomerRepository {
  readonly customers: Map<string, CustomerRecord>;
}

export interface InMemoryCustomerRepositoryOptions {
  readonly createId?: (() => string) | undefined;
}

export function createInMemoryCustomerRepository(
  options: InMemoryCustomerRepositoryOptions = {},
): InMemoryCustomerRepository {
  const customers = new Map<string, CustomerRecord>();
  let nextId = 1;
  const createId = options.createId ?? (() => `customer_${nextId++}`);

  function findByTelegramId(telegramUserId: bigint): CustomerRecord | null {
    return (
      [...customers.values()].find(
        (customer) => customer.telegramUserId === telegramUserId,
      ) ?? null
    );
  }

  function findByWebGuestId(webGuestId: string): CustomerRecord | null {
    return (
      [...customers.values()].find(
        (customer) => customer.webGuestId === webGuestId,
      ) ?? null
    );
  }

  return {
    customers,

    async findOrCreateByTelegramId(telegramUserId) {
      const existing = findByTelegramId(telegramUserId);
      if (existing !== null) {
        return existing;
      }

      const customer: CustomerRecord = {
        id: createId(),
        telegramUserId,
        webGuestId: null,
      };
      customers.set(customer.id, customer);
      return customer;
    },

    async findOrCreateByWebGuestId(webGuestId) {
      const existing = findByWebGuestId(webGuestId);
      if (existing !== null) {
        return existing;
      }

      const customer: CustomerRecord = {
        id: createId(),
        telegramUserId: null,
        webGuestId,
      };
      customers.set(customer.id, customer);
      return customer;
    },

    async findByWebGuestId(webGuestId) {
      return findByWebGuestId(webGuestId);
    },
  };
}
