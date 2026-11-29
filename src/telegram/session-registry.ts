import type { CartService } from '../services/cart.service.js';
import type { ConversationSessionStore } from '../session/conversation-session-store.js';

export class InvalidTelegramUserError extends Error {
  constructor() {
    super('A valid Telegram user ID is required.');
    this.name = 'InvalidTelegramUserError';
  }
}

export interface TelegramSessionRegistry {
  getSessionId(telegramUserId: number): string;
  reset(telegramUserId: number): string;
}

export interface TelegramSessionRegistryOptions {
  readonly sessionStore: ConversationSessionStore;
  readonly cartService: Pick<CartService, 'clearCart'>;
}

function userIdKey(telegramUserId: number): string {
  if (!Number.isSafeInteger(telegramUserId) || telegramUserId <= 0) {
    throw new InvalidTelegramUserError();
  }

  return String(telegramUserId);
}

/**
 * Maps a Telegram user to an independent application session. The mapping is
 * process-local, like every other store in the MVP.
 */
export function createTelegramSessionRegistry({
  sessionStore,
  cartService,
}: TelegramSessionRegistryOptions): TelegramSessionRegistry {
  const sessions = new Map<string, string>();

  return {
    getSessionId(telegramUserId) {
      const key = userIdKey(telegramUserId);
      const existing = sessions.get(key);

      if (existing !== undefined) {
        return existing;
      }

      const sessionId = sessionStore.createSession().sessionId;
      sessions.set(key, sessionId);
      return sessionId;
    },

    reset(telegramUserId) {
      const key = userIdKey(telegramUserId);
      const existing = sessions.get(key);

      if (existing !== undefined) {
        // Orders have no delete API; they become unreachable once the mapping
        // moves to a fresh session. Conversation and cart state are cleared.
        cartService.clearCart(existing);
        sessionStore.clearSession(existing);
      }

      const sessionId = sessionStore.createSession().sessionId;
      sessions.set(key, sessionId);
      return sessionId;
    },
  };
}
