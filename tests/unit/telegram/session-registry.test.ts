import { describe, expect, it } from 'vitest';
import { createCartService } from '../../../src/services/cart.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createConversationSessionStore } from '../../../src/session/conversation-session-store.js';
import {
  createTelegramSessionRegistry,
  InvalidTelegramUserError,
} from '../../../src/telegram/session-registry.js';

function createHarness() {
  let nextId = 1;
  const sessionStore = createConversationSessionStore({
    createId: () => `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
  });
  const cartService = createCartService(createMenuService());
  const registry = createTelegramSessionRegistry({ sessionStore, cartService });
  return { registry, sessionStore, cartService };
}

describe('telegram session registry', () => {
  it('reuses one session per Telegram user', () => {
    const { registry } = createHarness();

    const first = registry.getSessionId(1001);
    const second = registry.getSessionId(1001);

    expect(second).toBe(first);
  });

  it('isolates different Telegram users', () => {
    const { registry } = createHarness();

    expect(registry.getSessionId(1001)).not.toBe(registry.getSessionId(1002));
  });

  it('rejects invalid Telegram user IDs', () => {
    const { registry } = createHarness();

    expect(() => registry.getSessionId(0)).toThrow(InvalidTelegramUserError);
    expect(() => registry.getSessionId(-1)).toThrow(InvalidTelegramUserError);
    expect(() => registry.getSessionId(1.5)).toThrow(InvalidTelegramUserError);
  });

  it('resets to a fresh session and clears the old cart and history', () => {
    const { registry, sessionStore, cartService } = createHarness();
    const oldSessionId = registry.getSessionId(1001);
    cartService.addItem(oldSessionId, 'vegetable_samosa', 1);
    sessionStore.updateSession(oldSessionId, [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi' },
    ]);

    const newSessionId = registry.reset(1001);

    expect(newSessionId).not.toBe(oldSessionId);
    expect(registry.getSessionId(1001)).toBe(newSessionId);
    expect(sessionStore.getSession(newSessionId).messages).toEqual([]);
    expect(cartService.getCart(newSessionId).itemCount).toBe(0);
    expect(cartService.getCart(oldSessionId).itemCount).toBe(0);
    expect(() => sessionStore.getSession(oldSessionId)).toThrow();
  });
});
