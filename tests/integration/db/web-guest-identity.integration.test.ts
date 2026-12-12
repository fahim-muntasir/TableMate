import type { ModelMessage } from 'ai';
import { describe, expect, it } from 'vitest';
import { asDatabaseError, UniqueConstraintError } from '../../../src/db/errors.js';
import { createCustomerRepository } from '../../../src/repositories/customer.repository.js';
import { createConversationSessionRepository } from '../../../src/repositories/conversation-session.repository.js';
import { createCartService } from '../../../src/services/cart.service.js';
import { createCustomerSessionService } from '../../../src/services/customer-session.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createConversationSessionStore } from '../../../src/session/conversation-session-store.js';
import { useTestDatabase } from '../../helpers/database.js';

const testDatabase = useTestDatabase();

const GUEST_A = 'guest_aaaaaaaaaaaaaaaaaaaa';
const GUEST_B = 'guest_bbbbbbbbbbbbbbbbbbbb';
const UNKNOWN_GUEST = 'guest_cccccccccccccccccccc';

let sessionNumber = 1;

function nextSessionUuid(): string {
  return `00000000-0000-4000-8000-${String(sessionNumber++).padStart(12, '0')}`;
}

function createHarness() {
  const customerRepository = createCustomerRepository(testDatabase.database.prisma);
  const sessionRepository = createConversationSessionRepository(
    testDatabase.database.prisma,
  );
  const sessionStore = createConversationSessionStore({
    repository: sessionRepository,
    createId: nextSessionUuid,
  });
  const cartService = createCartService(createMenuService());
  const service = createCustomerSessionService({
    customerRepository,
    sessionRepository,
    sessionStore,
    cartService,
  });

  return {
    prisma: testDatabase.database.prisma,
    customerRepository,
    sessionRepository,
    sessionStore,
    cartService,
    service,
  };
}

const history: readonly ModelMessage[] = [
  { role: 'user', content: 'Add one vegetable samosa.' },
  { role: 'assistant', content: 'Added one vegetable samosa.' },
];

describe('PostgreSQL web guest identity', () => {
  it('adds a nullable unique webGuestId column', async () => {
    const columns = await testDatabase.database.prisma.$queryRaw<
      Array<{ columnName: string; isNullable: string }>
    >`
      SELECT column_name AS "columnName", is_nullable AS "isNullable"
      FROM information_schema.columns
      WHERE table_name = 'Customer' AND column_name = 'webGuestId'
    `;

    expect(columns).toEqual([{ columnName: 'webGuestId', isNullable: 'YES' }]);

    const indexes = await testDatabase.database.prisma.$queryRaw<
      Array<{ indexname: string; indexdef: string }>
    >`
      SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'Customer'
    `;
    const uniqueIndex = indexes.find(
      (index) => index.indexname === 'Customer_webGuestId_key',
    );
    expect(uniqueIndex?.indexdef).toContain('UNIQUE INDEX');
  });

  it('keeps the one-active-session partial unique index', async () => {
    const indexes = await testDatabase.database.prisma.$queryRaw<
      Array<{ indexname: string; indexdef: string }>
    >`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE tablename = 'ConversationSession'
    `;
    const partial = indexes.find(
      (index) =>
        index.indexname === 'ConversationSession_one_active_per_customer_key',
    );

    expect(partial?.indexdef).toContain('UNIQUE INDEX');
    expect(partial?.indexdef).toContain("status = 'ACTIVE'");
    expect(partial?.indexdef).toContain('"customerId" IS NOT NULL');
  });

  it('creates one customer per guest and stores no other identity', async () => {
    const { customerRepository, prisma } = createHarness();

    const first = await customerRepository.findOrCreateByWebGuestId(GUEST_A);
    const second = await customerRepository.findOrCreateByWebGuestId(GUEST_A);
    const other = await customerRepository.findOrCreateByWebGuestId(GUEST_B);

    expect(second.id).toBe(first.id);
    expect(first.webGuestId).toBe(GUEST_A);
    expect(first.telegramUserId).toBeNull();
    expect(other.id).not.toBe(first.id);
    expect(await prisma.customer.count()).toBe(2);
    await expect(
      customerRepository.findByWebGuestId(GUEST_A),
    ).resolves.toEqual(first);
    await expect(
      customerRepository.findByWebGuestId(UNKNOWN_GUEST),
    ).resolves.toBeNull();
  });

  it('rejects a duplicate web guest identifier at the database level', async () => {
    const { customerRepository, prisma } = createHarness();
    const customer = await customerRepository.findOrCreateByWebGuestId(GUEST_A);

    try {
      await prisma.customer.create({ data: { webGuestId: GUEST_A } });
      expect.unreachable('duplicate webGuestId must be rejected');
    } catch (error) {
      expect(asDatabaseError(error)).toBeInstanceOf(UniqueConstraintError);
    }

    expect(await prisma.customer.count()).toBe(1);
    expect(customer.webGuestId).toBe(GUEST_A);
  });

  it('keeps Telegram and web customers independent', async () => {
    const { customerRepository } = createHarness();

    const web = await customerRepository.findOrCreateByWebGuestId(GUEST_A);
    const telegram = await customerRepository.findOrCreateByTelegramId(1001n);

    expect(telegram.id).not.toBe(web.id);
    expect(telegram.telegramUserId).toBe(1001n);
    expect(telegram.webGuestId).toBeNull();
    expect(web.telegramUserId).toBeNull();
  });

  it('creates exactly one active session under concurrent first requests', async () => {
    const { service, prisma } = createHarness();

    const [first, second] = await Promise.all([
      service.getSessionIdForWebGuest(GUEST_A),
      service.getSessionIdForWebGuest(GUEST_A),
    ]);

    expect(second).toBe(first);
    const customer = await prisma.customer.findUniqueOrThrow({
      where: { webGuestId: GUEST_A },
      select: { id: true },
    });
    expect(
      await prisma.conversationSession.count({
        where: { customerId: customer.id, status: 'ACTIVE' },
      }),
    ).toBe(1);
  });

  it('reports session state without writing for an unknown guest', async () => {
    const { service, prisma } = createHarness();

    await expect(service.getWebGuestSession(UNKNOWN_GUEST)).resolves.toEqual({
      active: false,
      startedAt: null,
      lastActivityAt: null,
    });
    expect(
      await prisma.customer.count({ where: { webGuestId: UNKNOWN_GUEST } }),
    ).toBe(0);
  });

  it('reports ISO timestamps from the persisted session row', async () => {
    const { service } = createHarness();
    const sessionId = await service.getSessionIdForWebGuest(GUEST_A);

    const state = await service.getWebGuestSession(GUEST_A);

    expect(state.active).toBe(true);
    expect(state.startedAt).toBe(new Date(state.startedAt!).toISOString());
    expect(state.lastActivityAt).toBe(
      new Date(state.lastActivityAt!).toISOString(),
    );
    expect(sessionId).toMatch(/^session_/);
  });

  it('resets to a fresh persisted session and deletes the old history', async () => {
    const { service, sessionStore, cartService, prisma } = createHarness();
    const oldSessionId = await service.getSessionIdForWebGuest(GUEST_A);
    await sessionStore.updateSession(oldSessionId, history);
    cartService.addItem(oldSessionId, 'vegetable_samosa', 1);

    const newSessionId = await service.resetWebGuestSession(GUEST_A);

    expect(newSessionId).not.toBe(oldSessionId);
    expect(
      await prisma.conversationSession.findUnique({ where: { id: oldSessionId } }),
    ).toBeNull();
    expect(
      await prisma.conversationMessage.count({ where: { sessionId: oldSessionId } }),
    ).toBe(0);
    expect(
      await prisma.conversationSession.findFirst({
        where: { id: newSessionId, status: 'ACTIVE' },
      }),
    ).not.toBeNull();
    expect(
      await prisma.customer.count({ where: { webGuestId: GUEST_A } }),
    ).toBe(1);
    expect(cartService.getCart(oldSessionId).itemCount).toBe(0);
  });

  it('isolates reset between guests', async () => {
    const { service, prisma } = createHarness();
    const first = await service.getSessionIdForWebGuest(GUEST_A);
    const second = await service.getSessionIdForWebGuest(GUEST_B);

    await service.resetWebGuestSession(GUEST_A);

    expect(
      await prisma.conversationSession.findFirst({
        where: { id: second, status: 'ACTIVE' },
      }),
    ).not.toBeNull();
    await expect(service.getSessionIdForWebGuest(GUEST_B)).resolves.toBe(second);
    await expect(service.getSessionIdForWebGuest(GUEST_A)).resolves.not.toBe(
      first,
    );
  });
});
