import type { CustomerSessionService } from '../services/customer-session.service.js';

export { InvalidTelegramUserError } from '../services/customer-session.service.js';

export interface TelegramSessionRegistry {
  getSessionId(telegramUserId: number): Promise<string>;
  reset(telegramUserId: number): Promise<string>;
}

export interface TelegramSessionRegistryOptions {
  readonly customerSessionService: CustomerSessionService;
}

/**
 * Telegram-facing adapter. Customer/session persistence lives in the shared
 * customer-session service so the Telegram layer never touches the database.
 */
export function createTelegramSessionRegistry({
  customerSessionService,
}: TelegramSessionRegistryOptions): TelegramSessionRegistry {
  return {
    getSessionId: (telegramUserId) =>
      customerSessionService.getSessionId(telegramUserId),
    reset: (telegramUserId) => customerSessionService.reset(telegramUserId),
  };
}
