import type { CartService } from './cart.service.js';
import {
  SessionIdCollisionError,
  type ConversationSessionStore,
} from '../session/conversation-session-store.js';
import { UniqueConstraintError } from '../db/errors.js';
import { webGuestIdSchema } from '../domain/web-guest.js';
import type { CustomerRepository } from '../repositories/customer.repository.js';
import type { ConversationSessionRepository } from '../repositories/conversation-session.repository.js';

export class InvalidTelegramUserError extends Error {
  constructor() {
    super('A valid Telegram user ID is required.');
    this.name = 'InvalidTelegramUserError';
  }
}

export class InvalidWebGuestIdError extends Error {
  constructor() {
    super('A valid web guest identifier is required.');
    this.name = 'InvalidWebGuestIdError';
  }
}

/** Transport-neutral session state for the web channel. Timestamps are ISO 8601. */
export interface WebGuestSessionState {
  readonly active: boolean;
  readonly startedAt: string | null;
  readonly lastActivityAt: string | null;
}

export interface CustomerSessionService {
  getSessionId(telegramUserId: number): Promise<string>;
  reset(telegramUserId: number): Promise<string>;
  getSessionIdForWebGuest(webGuestId: string): Promise<string>;
  /** Read-only lookup used by history reads; never creates a customer or session. */
  findSessionIdForWebGuest(webGuestId: string): Promise<string | null>;
  getWebGuestSession(webGuestId: string): Promise<WebGuestSessionState>;
  resetWebGuestSession(webGuestId: string): Promise<string>;
}

export interface CustomerSessionServiceOptions {
  readonly customerRepository: CustomerRepository;
  readonly sessionRepository: ConversationSessionRepository;
  readonly sessionStore: ConversationSessionStore;
  readonly cartService: Pick<CartService, 'clearCart'>;
}

const INACTIVE_WEB_GUEST_SESSION: WebGuestSessionState = Object.freeze({
  active: false,
  startedAt: null,
  lastActivityAt: null,
});

function toTelegramUserId(telegramUserId: number): bigint {
  if (!Number.isSafeInteger(telegramUserId) || telegramUserId <= 0) {
    throw new InvalidTelegramUserError();
  }

  return BigInt(telegramUserId);
}

function toWebGuestId(webGuestId: string): string {
  const parsed = webGuestIdSchema.safeParse(webGuestId);
  if (!parsed.success) {
    throw new InvalidWebGuestIdError();
  }

  return parsed.data;
}

/**
 * Maps an external customer identity to one active application session. The
 * database enforces at most one ACTIVE session per customer; a concurrent
 * creator that loses the race re-reads the winning session.
 */
export function createCustomerSessionService({
  customerRepository,
  sessionRepository,
  sessionStore,
  cartService,
}: CustomerSessionServiceOptions): CustomerSessionService {
  async function createOrGetActiveSession(customerId: string): Promise<string> {
    const existing = await sessionRepository.findActiveSessionIdByCustomer(customerId);
    if (existing !== null) {
      return existing;
    }

    try {
      return (await sessionStore.createSession(customerId)).sessionId;
    } catch (error) {
      if (
        error instanceof SessionIdCollisionError ||
        error instanceof UniqueConstraintError
      ) {
        const raced = await sessionRepository.findActiveSessionIdByCustomer(customerId);
        if (raced !== null) {
          return raced;
        }
      }
      throw error;
    }
  }

  /**
   * Shared reset policy for every identity channel: clear in-memory cart state,
   * remove the session and its history, then allocate a fresh active session.
   */
  async function resetCustomerSession(customerId: string): Promise<string> {
    const existing = await sessionRepository.findActiveSessionIdByCustomer(customerId);

    if (existing !== null) {
      // Orders have no delete API; they become unreachable once the session
      // is removed. Conversation and cart state are cleared.
      cartService.clearCart(existing);
      await sessionStore.clearSession(existing);
    }

    return createOrGetActiveSession(customerId);
  }

  async function readWebGuestSession(
    webGuestId: string,
  ): Promise<WebGuestSessionState> {
    const customer = await customerRepository.findByWebGuestId(webGuestId);
    if (customer === null) {
      return INACTIVE_WEB_GUEST_SESSION;
    }

    const metadata =
      await sessionRepository.findActiveSessionMetadataByCustomer(customer.id);
    if (metadata === null) {
      return INACTIVE_WEB_GUEST_SESSION;
    }

    return {
      active: true,
      startedAt: metadata.createdAt.toISOString(),
      lastActivityAt: metadata.lastActivityAt.toISOString(),
    };
  }

  return {
    async getSessionId(telegramUserId) {
      const customer = await customerRepository.findOrCreateByTelegramId(
        toTelegramUserId(telegramUserId),
      );
      return createOrGetActiveSession(customer.id);
    },

    async reset(telegramUserId) {
      const customer = await customerRepository.findOrCreateByTelegramId(
        toTelegramUserId(telegramUserId),
      );
      return resetCustomerSession(customer.id);
    },

    async getSessionIdForWebGuest(webGuestId) {
      const customer = await customerRepository.findOrCreateByWebGuestId(
        toWebGuestId(webGuestId),
      );
      return createOrGetActiveSession(customer.id);
    },

    async findSessionIdForWebGuest(webGuestId) {
      const customer = await customerRepository.findByWebGuestId(
        toWebGuestId(webGuestId),
      );
      if (customer === null) {
        return null;
      }

      return sessionRepository.findActiveSessionIdByCustomer(customer.id);
    },

    async getWebGuestSession(webGuestId) {
      return readWebGuestSession(toWebGuestId(webGuestId));
    },

    async resetWebGuestSession(webGuestId) {
      const customer = await customerRepository.findOrCreateByWebGuestId(
        toWebGuestId(webGuestId),
      );
      return resetCustomerSession(customer.id);
    },
  };
}
