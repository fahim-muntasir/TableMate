import { describe, expect, it } from 'vitest';
import { UniqueConstraintError } from '../../../src/db/errors.js';
import type { ConversationSessionRepository } from '../../../src/repositories/conversation-session.repository.js';
import { createCartService } from '../../../src/services/cart.service.js';
import {
  InvalidWebGuestIdError,
  createCustomerSessionService,
} from '../../../src/services/customer-session.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createConversationSessionStore } from '../../../src/session/conversation-session-store.js';
import {
  createInMemoryCustomerRepository,
  createInMemorySessionRepository,
} from '../../helpers/in-memory-repositories.js';
import { createWebGuestHarness } from '../../helpers/web-guest-harness.js';

const GUEST_A = 'guest_aaaaaaaaaaaaaaaaaaaa';
const GUEST_B = 'guest_bbbbbbbbbbbbbbbbbbbb';
const START = Date.parse('2026-12-12T00:00:00.000Z');

describe('web guest sessions', () => {
  it('creates one active session and reuses it for the same guest', async () => {
    const { service, customerRepository, sessionRepository } =
      createWebGuestHarness();

    const first = await service.getSessionIdForWebGuest(GUEST_A);
    const second = await service.getSessionIdForWebGuest(GUEST_A);

    expect(second).toBe(first);
    expect(first).toMatch(/^session_/);
    expect(customerRepository.customers.size).toBe(1);
    expect(sessionRepository.sessions.size).toBe(1);
  });

  it('isolates two browser guests', async () => {
    const { service, customerRepository } = createWebGuestHarness();

    const first = await service.getSessionIdForWebGuest(GUEST_A);
    const second = await service.getSessionIdForWebGuest(GUEST_B);

    expect(second).not.toBe(first);
    expect(customerRepository.customers.size).toBe(2);
  });

  it('creates one customer and session under concurrent first requests', async () => {
    const { service, customerRepository, sessionRepository } =
      createWebGuestHarness();

    const [first, second] = await Promise.all([
      service.getSessionIdForWebGuest(GUEST_A),
      service.getSessionIdForWebGuest(GUEST_A),
    ]);

    expect(second).toBe(first);
    expect(customerRepository.customers.size).toBe(1);
    expect(sessionRepository.sessions.size).toBe(1);
  });

  it.each([
    '',
    'session_00000000-0000-4000-8000-000000000001',
    'customer_1',
    'guest_short',
    `guest_${'x'.repeat(65)}`,
    ' guest_aaaaaaaaaaaaaaaaaaaa',
  ])('rejects the invalid guest identifier %j before persistence', async (id) => {
    const { service, customerRepository } = createWebGuestHarness();

    await expect(service.getSessionIdForWebGuest(id)).rejects.toThrow(
      InvalidWebGuestIdError,
    );
    await expect(service.findSessionIdForWebGuest(id)).rejects.toThrow(
      InvalidWebGuestIdError,
    );
    await expect(service.resetWebGuestSession(id)).rejects.toThrow(
      InvalidWebGuestIdError,
    );
    await expect(service.getWebGuestSession(id)).rejects.toThrow(
      InvalidWebGuestIdError,
    );
    expect(customerRepository.customers.size).toBe(0);
  });

  it('reports an inactive state for a valid but unknown guest without writing', async () => {
    const { service, customerRepository, sessionRepository } =
      createWebGuestHarness();

    await expect(service.getWebGuestSession(GUEST_A)).resolves.toEqual({
      active: false,
      startedAt: null,
      lastActivityAt: null,
    });
    expect(customerRepository.customers.size).toBe(0);
    expect(sessionRepository.sessions.size).toBe(0);
  });

  it('finds the active session id read-only for a known guest', async () => {
    const { service, customerRepository, sessionRepository } =
      createWebGuestHarness();
    const sessionId = await service.getSessionIdForWebGuest(GUEST_A);

    await expect(service.findSessionIdForWebGuest(GUEST_A)).resolves.toBe(
      sessionId,
    );
    expect(customerRepository.customers.size).toBe(1);
    expect(sessionRepository.sessions.size).toBe(1);

    await expect(
      service.findSessionIdForWebGuest('guest_cccccccccccccccccccc'),
    ).resolves.toBeNull();
    expect(customerRepository.customers.size).toBe(1);
    expect(sessionRepository.sessions.size).toBe(1);
  });

  it('rejects an invalid guest identifier in the read-only lookup', async () => {
    const { service, customerRepository } = createWebGuestHarness();

    await expect(
      service.findSessionIdForWebGuest('session_00000000-0000-4000-8000-000000000001'),
    ).rejects.toThrow(InvalidWebGuestIdError);
    expect(customerRepository.customers.size).toBe(0);
  });

  it('reports active state timestamps from the session row', async () => {
    const { service, sessionStore, clock } = createWebGuestHarness();
    const sessionId = await service.getSessionIdForWebGuest(GUEST_A);
    clock.advance(5_000);
    await sessionStore.updateSession(sessionId, [
      { role: 'user', content: 'Hello' },
    ]);

    await expect(service.getWebGuestSession(GUEST_A)).resolves.toEqual({
      active: true,
      startedAt: new Date(START).toISOString(),
      lastActivityAt: new Date(START + 5_000).toISOString(),
    });
  });

  it('resets to a fresh session and clears the old cart and history', async () => {
    const { service, sessionStore, cartService, customerRepository } =
      createWebGuestHarness();
    const oldSessionId = await service.getSessionIdForWebGuest(GUEST_A);
    cartService.addItem(oldSessionId, 'vegetable_samosa', 1);
    await sessionStore.updateSession(oldSessionId, [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi' },
    ]);

    const newSessionId = await service.resetWebGuestSession(GUEST_A);

    expect(newSessionId).not.toBe(oldSessionId);
    expect(await service.getSessionIdForWebGuest(GUEST_A)).toBe(newSessionId);
    expect((await sessionStore.getSession(newSessionId)).messages).toEqual([]);
    expect(cartService.getCart(newSessionId).itemCount).toBe(0);
    expect(cartService.getCart(oldSessionId).itemCount).toBe(0);
    await expect(sessionStore.getSession(oldSessionId)).rejects.toThrow();
    expect(customerRepository.customers.size).toBe(1);
  });

  it('creates a session on reset for a guest that has not started one', async () => {
    const { service } = createWebGuestHarness();

    const sessionId = await service.resetWebGuestSession(GUEST_A);

    expect(sessionId).toMatch(/^session_/);
    await expect(service.getWebGuestSession(GUEST_A)).resolves.toMatchObject({
      active: true,
    });
  });

  it('keeps Telegram and web identities independent', async () => {
    const { service, sessionStore, customerRepository } =
      createWebGuestHarness();

    const telegramSessionId = await service.getSessionId(1001);
    const webSessionId = await service.getSessionIdForWebGuest(GUEST_A);
    await sessionStore.updateSession(telegramSessionId, [
      { role: 'user', content: 'Telegram history' },
    ]);

    const resetWebSessionId = await service.resetWebGuestSession(GUEST_A);

    expect(webSessionId).not.toBe(telegramSessionId);
    expect(resetWebSessionId).not.toBe(telegramSessionId);
    expect(customerRepository.customers.size).toBe(2);
    expect((await sessionStore.getSession(telegramSessionId)).messages).toEqual([
      { role: 'user', content: 'Telegram history' },
    ]);
    expect(await service.getSessionId(1001)).toBe(telegramSessionId);
  });

  it('re-reads the winning session when a concurrent create loses the race', async () => {
    const winnerSessionId =
      'session_00000000-0000-4000-8000-000000000099';
    const customerRepository = createInMemoryCustomerRepository();
    const baseSessions = createInMemorySessionRepository();
    let lookups = 0;

    const racingRepository: ConversationSessionRepository = {
      ...baseSessions,
      async findActiveSessionIdByCustomer() {
        lookups += 1;
        return lookups === 1 ? null : winnerSessionId;
      },
      async createSession() {
        throw new UniqueConstraintError(['customerId']);
      },
    };

    const service = createCustomerSessionService({
      customerRepository,
      sessionRepository: racingRepository,
      sessionStore: createConversationSessionStore({
        repository: racingRepository,
        createId: () => '00000000-0000-4000-8000-000000000001',
      }),
      cartService: createCartService(createMenuService()),
    });

    await expect(service.getSessionIdForWebGuest(GUEST_A)).resolves.toBe(
      winnerSessionId,
    );
  });
});
