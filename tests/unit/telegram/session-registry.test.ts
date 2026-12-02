import { describe, expect, it } from 'vitest';
import { createCartService } from '../../../src/services/cart.service.js';
import { createCustomerSessionService } from '../../../src/services/customer-session.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createConversationSessionStore } from '../../../src/session/conversation-session-store.js';
import {
  createTelegramSessionRegistry,
  InvalidTelegramUserError,
} from '../../../src/telegram/session-registry.js';
import {
  createInMemoryCustomerRepository,
  createInMemorySessionRepository,
} from '../../helpers/in-memory-repositories.js';

function createHarness() {
  let nextId = 1;
  const sessionRepository = createInMemorySessionRepository();
  const customerRepository = createInMemoryCustomerRepository();
  const sessionStore = createConversationSessionStore({
    repository: sessionRepository,
    createId: () => `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
  });
  const cartService = createCartService(createMenuService());
  const customerSessionService = createCustomerSessionService({
    customerRepository,
    sessionRepository,
    sessionStore,
    cartService,
  });
  const registry = createTelegramSessionRegistry({ customerSessionService });
  return {
    registry,
    sessionStore,
    cartService,
    customerRepository,
    sessionRepository,
  };
}

describe('telegram session registry', () => {
  it('reuses one session per Telegram user', async () => {
    const { registry } = createHarness();

    const first = await registry.getSessionId(1001);
    const second = await registry.getSessionId(1001);

    expect(second).toBe(first);
  });

  it('isolates different Telegram users', async () => {
    const { registry } = createHarness();

    expect(await registry.getSessionId(1001)).not.toBe(
      await registry.getSessionId(1002),
    );
  });

  it('creates one active session under concurrent first messages', async () => {
    const { registry, customerRepository } = createHarness();

    const [first, second] = await Promise.all([
      registry.getSessionId(1001),
      registry.getSessionId(1001),
    ]);

    expect(second).toBe(first);
    expect(customerRepository.customers.size).toBe(1);
  });

  it('rejects invalid Telegram user IDs', async () => {
    const { registry } = createHarness();

    await expect(registry.getSessionId(0)).rejects.toThrow(
      InvalidTelegramUserError,
    );
    await expect(registry.getSessionId(-1)).rejects.toThrow(
      InvalidTelegramUserError,
    );
    await expect(registry.getSessionId(1.5)).rejects.toThrow(
      InvalidTelegramUserError,
    );
  });

  it('resets to a fresh session and clears the old cart and history', async () => {
    const { registry, sessionStore, cartService } = createHarness();
    const oldSessionId = await registry.getSessionId(1001);
    cartService.addItem(oldSessionId, 'vegetable_samosa', 1);
    await sessionStore.updateSession(oldSessionId, [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi' },
    ]);

    const newSessionId = await registry.reset(1001);

    expect(newSessionId).not.toBe(oldSessionId);
    expect(await registry.getSessionId(1001)).toBe(newSessionId);
    expect((await sessionStore.getSession(newSessionId)).messages).toEqual([]);
    expect(cartService.getCart(newSessionId).itemCount).toBe(0);
    expect(cartService.getCart(oldSessionId).itemCount).toBe(0);
    await expect(sessionStore.getSession(oldSessionId)).rejects.toThrow();
  });
});
