import type { CartService } from './cart.service.js';
import {
  SessionIdCollisionError,
  type ConversationSessionStore,
} from '../session/conversation-session-store.js';
import { UniqueConstraintError } from '../db/errors.js';
import type { CustomerRepository } from '../repositories/customer.repository.js';
import type { ConversationSessionRepository } from '../repositories/conversation-session.repository.js';

export class InvalidTelegramUserError extends Error {
  constructor() {
    super('A valid Telegram user ID is required.');
    this.name = 'InvalidTelegramUserError';
  }
}

export interface CustomerSessionService {
  getSessionId(telegramUserId: number): Promise<string>;
  reset(telegramUserId: number): Promise<string>;
}

export interface CustomerSessionServiceOptions {
  readonly customerRepository: CustomerRepository;
  readonly sessionRepository: ConversationSessionRepository;
  readonly sessionStore: ConversationSessionStore;
  readonly cartService: Pick<CartService, 'clearCart'>;
}

function toTelegramUserId(telegramUserId: number): bigint {
  if (!Number.isSafeInteger(telegramUserId) || telegramUserId <= 0) {
    throw new InvalidTelegramUserError();
  }

  return BigInt(telegramUserId);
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
      const existing = await sessionRepository.findActiveSessionIdByCustomer(
        customer.id,
      );

      if (existing !== null) {
        // Orders have no delete API; they become unreachable once the session
        // is removed. Conversation and cart state are cleared.
        cartService.clearCart(existing);
        await sessionStore.clearSession(existing);
      }

      return createOrGetActiveSession(customer.id);
    },
  };
}
