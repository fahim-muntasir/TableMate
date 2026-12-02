import { UniqueConstraintError } from '../../src/db/errors.js';
import type { SessionStatus } from '../../src/generated/prisma/enums.js';
import type {
  CustomerRecord,
  CustomerRepository,
} from '../../src/repositories/customer.repository.js';
import type {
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
}

function copyMessage(message: StoredMessage): StoredMessage {
  return { role: message.role, payload: structuredClone(message.payload) };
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

/** Deterministic repository double that mirrors the production constraints. */
export function createInMemorySessionRepository(): InMemorySessionRepository {
  const sessions = new Map<string, MutableSession>();

  return {
    sessions,

    seedSession(sessionId, customerId = null) {
      sessions.set(sessionId, {
        sessionId,
        customerId,
        status: 'ACTIVE',
        messages: [],
      });
    },

    async createSession({ sessionId, customerId = null }: CreateSessionInput) {
      if (sessions.has(sessionId)) {
        throw new UniqueConstraintError(['id']);
      }

      if (customerId !== null) {
        const active = [...sessions.values()].find(
          (session) =>
            session.customerId === customerId && session.status === 'ACTIVE',
        );
        if (active !== undefined) {
          throw new UniqueConstraintError(['customerId']);
        }
      }

      const session: MutableSession = {
        sessionId,
        customerId,
        status: 'ACTIVE',
        messages: [],
      };
      sessions.set(sessionId, session);
      return copySession(session);
    },

    async findSession(sessionId) {
      const session = sessions.get(sessionId);
      return session === undefined ? null : copySession(session);
    },

    async findActiveSessionIdByCustomer(customerId) {
      return (
        [...sessions.values()].find(
          (session) =>
            session.customerId === customerId && session.status === 'ACTIVE',
        )?.sessionId ?? null
      );
    },

    async appendMessages(sessionId, messages) {
      const session = sessions.get(sessionId);
      if (session === undefined || session.status !== 'ACTIVE') {
        return false;
      }

      session.messages.push(...messages.map(copyMessage));
      return true;
    },

    async replaceMessages(sessionId, messages) {
      const session = sessions.get(sessionId);
      if (session === undefined || session.status !== 'ACTIVE') {
        return false;
      }

      session.messages = messages.map(copyMessage);
      return true;
    },

    async deleteSession(sessionId) {
      return sessions.delete(sessionId);
    },
  };
}

export interface InMemoryCustomerRepository extends CustomerRepository {
  readonly customers: Map<bigint, CustomerRecord>;
}

export interface InMemoryCustomerRepositoryOptions {
  readonly createId?: (() => string) | undefined;
}

export function createInMemoryCustomerRepository(
  options: InMemoryCustomerRepositoryOptions = {},
): InMemoryCustomerRepository {
  const customers = new Map<bigint, CustomerRecord>();
  let nextId = 1;
  const createId = options.createId ?? (() => `customer_${nextId++}`);

  return {
    customers,

    async findOrCreateByTelegramId(telegramUserId) {
      const existing = customers.get(telegramUserId);
      if (existing !== undefined) {
        return existing;
      }

      const customer = { id: createId(), telegramUserId };
      customers.set(telegramUserId, customer);
      return customer;
    },
  };
}
