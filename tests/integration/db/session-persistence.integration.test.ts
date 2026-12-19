import type { ModelMessage } from 'ai';
import { describe, expect, it } from 'vitest';
import { createDatabaseClient, type DatabaseClient } from '../../../src/db/client.js';
import {
  DatabaseError,
  UniqueConstraintError,
} from '../../../src/db/errors.js';
import { createCustomerRepository } from '../../../src/repositories/customer.repository.js';
import { createConversationSessionRepository } from '../../../src/repositories/conversation-session.repository.js';
import { createCartService } from '../../../src/services/cart.service.js';
import {
  createConversationHistoryService,
} from '../../../src/services/conversation-history.service.js';
import { createCustomerSessionService } from '../../../src/services/customer-session.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import {
  InvalidSessionIdError,
  SessionNotFoundError,
  createConversationSessionStore,
  type ConversationSessionStore,
} from '../../../src/session/conversation-session-store.js';
import { useTestDatabase } from '../../helpers/database.js';

const testDatabase = useTestDatabase();

let sessionNumber = 1;

function nextSessionUuid(): string {
  return `00000000-0000-4000-8000-${String(sessionNumber++).padStart(12, '0')}`;
}

function createStore(
  database: DatabaseClient = testDatabase.database,
): ConversationSessionStore {
  return createConversationSessionStore({
    repository: createConversationSessionRepository(database.prisma),
    createId: nextSessionUuid,
  });
}

function createCustomerService(database: DatabaseClient = testDatabase.database) {
  const sessionRepository = createConversationSessionRepository(database.prisma);
  const customerRepository = createCustomerRepository(database.prisma);
  const sessionStore = createConversationSessionStore({
    repository: sessionRepository,
    createId: nextSessionUuid,
  });
  const cartService = createCartService(createMenuService());

  return {
    customerRepository,
    sessionRepository,
    sessionStore,
    cartService,
    service: createCustomerSessionService({
      customerRepository,
      sessionRepository,
      sessionStore,
      cartService,
    }),
  };
}

const conversation: readonly ModelMessage[] = [
  { role: 'system', content: 'You are TableMate.' },
  { role: 'user', content: 'Add one vegetable samosa.' },
  {
    role: 'assistant',
    content: [
      { type: 'text', text: 'Adding it now.' },
      {
        type: 'tool-call',
        toolCallId: 'call_1',
        toolName: 'add_to_cart',
        input: { menuItemId: 'vegetable_samosa', quantity: 1 },
      },
    ],
  },
  {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId: 'call_1',
        toolName: 'add_to_cart',
        output: { type: 'text', value: 'Added one vegetable samosa.' },
      },
    ],
  },
  { role: 'assistant', content: 'Anything else?' },
];

describe('PostgreSQL conversation persistence', () => {
  it('creates and retrieves a session through Prisma', async () => {
    const sessionStore = createStore();
    const created = await sessionStore.createSession();

    expect(created.sessionId).toMatch(/^session_/);
    expect(created.messages).toEqual([]);
    await expect(sessionStore.getSession(created.sessionId)).resolves.toEqual(
      created,
    );
  });

  it('round-trips message order, roles, tool calls, and tool results', async () => {
    const sessionStore = createStore();
    const sessionId = (await sessionStore.createSession()).sessionId;

    await sessionStore.appendMessages(sessionId, conversation);

    const restored = await sessionStore.getSession(sessionId);
    expect(restored.messages).toEqual(conversation);

    const rows = await testDatabase.database.prisma.conversationMessage.findMany({
      where: { sessionId },
      orderBy: { sequence: 'asc' },
    });
    expect(rows.map((row) => row.sequence)).toEqual([0, 1, 2, 3, 4]);
    expect(rows.map((row) => row.role)).toEqual([
      'SYSTEM',
      'USER',
      'ASSISTANT',
      'TOOL',
      'ASSISTANT',
    ]);
    expect(rows[2]?.payload).toMatchObject({
      role: 'assistant',
      content: [
        { type: 'text', text: 'Adding it now.' },
        {
          type: 'tool-call',
          toolCallId: 'call_1',
          toolName: 'add_to_cart',
          input: { menuItemId: 'vegetable_samosa', quantity: 1 },
        },
      ],
    });
    expect(rows[3]?.payload).toMatchObject({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'call_1',
          toolName: 'add_to_cart',
          output: { type: 'text', value: 'Added one vegetable samosa.' },
        },
      ],
    });
  });

  it('persists nullable assistant presentation metadata and degrades malformed stored blocks', async () => {
    const store = createStore();
    const sessionId = (await store.createSession()).sessionId;
    const blocks = [
      {
        type: 'notice' as const,
        tone: 'warning' as const,
        text: 'Allergen data is mock data. Please speak with restaurant staff.',
      },
    ];

    await store.appendMessages(
      sessionId,
      [
        { role: 'user', content: 'Is this safe for allergies?' },
        { role: 'assistant', content: 'Please check with staff.' },
      ],
      [null, blocks],
    );

    const restored = await store.getSession(sessionId);
    expect(restored.messages).toHaveLength(2);
    expect(restored.presentations).toEqual([null, blocks]);

    const rows = await testDatabase.database.prisma.conversationMessage.findMany({
      where: { sessionId },
      orderBy: { sequence: 'asc' },
      select: { role: true, presentation: true },
    });
    expect(rows[0]?.presentation).toBeNull();
    expect(rows[1]?.presentation).toEqual(blocks);

    const history = createConversationHistoryService({ sessionStore: store });
    await expect(history.getHistory(sessionId)).resolves.toEqual([
      { role: 'user', text: 'Is this safe for allergies?' },
      { role: 'assistant', text: 'Please check with staff.', blocks },
    ]);

    await testDatabase.database.prisma.conversationMessage.updateMany({
      where: { sessionId, role: 'ASSISTANT' },
      data: { presentation: { type: 'html', html: '<script>alert(1)</script>' } },
    });

    await expect(history.getHistory(sessionId)).resolves.toEqual([
      { role: 'user', text: 'Is this safe for allergies?' },
      { role: 'assistant', text: 'Please check with staff.' },
    ]);
  });

  it('keeps history after a new database client reconnects', async () => {
    const first = createDatabaseClient(testDatabase.url);
    await first.connect();

    try {
      const firstStore = createStore(first);
      const sessionId = (await firstStore.createSession()).sessionId;
      await firstStore.appendMessages(sessionId, conversation);

      const second = createDatabaseClient(testDatabase.url);
      await second.connect();
      try {
        const secondStore = createStore(second);
        await expect(secondStore.getSession(sessionId)).resolves.toMatchObject({
          sessionId,
          messages: conversation,
        });
      } finally {
        await second.disconnect();
      }
    } finally {
      await first.disconnect();
    }
  });

  it('keeps Telegram customer sessions and history across restarts', async () => {
    const first = createDatabaseClient(testDatabase.url);
    await first.connect();

    try {
      const firstHarness = createCustomerService(first);
      const sessionId = await firstHarness.service.getSessionId(7001);
      await firstHarness.sessionStore.appendMessages(sessionId, conversation);

      const second = createDatabaseClient(testDatabase.url);
      await second.connect();
      try {
        const secondHarness = createCustomerService(second);
        await expect(secondHarness.service.getSessionId(7001)).resolves.toBe(
          sessionId,
        );
        await expect(
          secondHarness.sessionStore.getSession(sessionId),
        ).resolves.toMatchObject({ messages: conversation });
      } finally {
        await second.disconnect();
      }
    } finally {
      await first.disconnect();
    }
  });

  it('isolates multiple customers and their conversations', async () => {
    const { service, sessionStore, customerRepository } = createCustomerService();

    const firstSessionId = await service.getSessionId(7101);
    const secondSessionId = await service.getSessionId(7102);
    await sessionStore.appendMessages(firstSessionId, [
      { role: 'user', content: 'First customer message.' },
    ]);
    await sessionStore.appendMessages(secondSessionId, [
      { role: 'user', content: 'Second customer message.' },
    ]);

    const first = await sessionStore.getSession(firstSessionId);
    const second = await sessionStore.getSession(secondSessionId);
    expect(JSON.stringify(first.messages)).toContain('First customer message.');
    expect(JSON.stringify(first.messages)).not.toContain('Second customer message.');
    expect(JSON.stringify(second.messages)).toContain('Second customer message.');
    expect(JSON.stringify(second.messages)).not.toContain('First customer message.');

    const customers = await testDatabase.database.prisma.customer.findMany();
    expect(customers).toHaveLength(2);
    expect(customers.map((customer) => customer.telegramUserId?.toString()).sort()).toEqual([
      '7101',
      '7102',
    ]);
    await expect(
      customerRepository.findOrCreateByTelegramId(7101n),
    ).resolves.toMatchObject({ telegramUserId: 7101n });
  });

  it('creates one active session per customer under concurrent first messages', async () => {
    const { service, sessionRepository } = createCustomerService();

    const [first, second] = await Promise.all([
      service.getSessionId(7201),
      service.getSessionId(7201),
    ]);

    expect(second).toBe(first);
    const customer = await testDatabase.database.prisma.customer.findUnique({
      where: { telegramUserId: 7201n },
    });
    expect(customer).not.toBeNull();
    if (customer === null) {
      throw new Error('expected a persisted customer');
    }

    const activeCount = await testDatabase.database.prisma.conversationSession.count({
      where: { customerId: customer.id, status: 'ACTIVE' },
    });
    expect(activeCount).toBe(1);

    await expect(
      sessionRepository.createSession({
        sessionId: `session_${nextSessionUuid()}`,
        customerId: customer.id,
      }),
    ).rejects.toBeInstanceOf(UniqueConstraintError);
  });

  it('clears a session and cascades its messages', async () => {
    const sessionStore = createStore();
    const sessionId = (await sessionStore.createSession()).sessionId;
    await sessionStore.appendMessages(sessionId, conversation);

    await expect(sessionStore.clearSession(sessionId)).resolves.toBe(true);
    await expect(sessionStore.getSession(sessionId)).rejects.toThrow(
      SessionNotFoundError,
    );
    await expect(sessionStore.clearSession(sessionId)).resolves.toBe(false);

    const messageCount = await testDatabase.database.prisma.conversationMessage.count({
      where: { sessionId },
    });
    expect(messageCount).toBe(0);
  });

  it('rejects invalid, unknown, ended, and expired sessions consistently', async () => {
    const sessionStore = createStore();
    const sessionId = (await sessionStore.createSession()).sessionId;

    await expect(sessionStore.getSession('bad-id')).rejects.toThrow(
      InvalidSessionIdError,
    );
    await expect(
      sessionStore.getSession('session_ffffffff-ffff-4fff-8fff-ffffffffffff'),
    ).rejects.toThrow(SessionNotFoundError);

    await testDatabase.database.prisma.conversationSession.update({
      where: { id: sessionId },
      data: { status: 'ENDED', endedAt: new Date() },
    });
    await expect(sessionStore.getSession(sessionId)).rejects.toThrow(
      SessionNotFoundError,
    );
    await expect(
      sessionStore.appendMessages(sessionId, [
        { role: 'user', content: 'Too late.' },
      ]),
    ).rejects.toThrow(SessionNotFoundError);

    const expiredId = (await sessionStore.createSession()).sessionId;
    await testDatabase.database.prisma.conversationSession.update({
      where: { id: expiredId },
      data: { status: 'EXPIRED', endedAt: new Date() },
    });
    await expect(sessionStore.getSession(expiredId)).rejects.toThrow(
      SessionNotFoundError,
    );
  });

  it('serializes concurrent appends without losing messages or sequences', async () => {
    const sessionStore = createStore();
    const sessionId = (await sessionStore.createSession()).sessionId;

    await Promise.all([
      sessionStore.appendMessages(sessionId, [
        { role: 'user', content: 'Concurrent A1' },
        { role: 'assistant', content: 'Concurrent A2' },
      ]),
      sessionStore.appendMessages(sessionId, [
        { role: 'user', content: 'Concurrent B1' },
        { role: 'assistant', content: 'Concurrent B2' },
      ]),
    ]);

    const restored = await sessionStore.getSession(sessionId);
    expect(restored.messages).toHaveLength(4);
    const serialized = JSON.stringify(restored.messages);
    expect(serialized).toContain('Concurrent A1');
    expect(serialized).toContain('Concurrent A2');
    expect(serialized).toContain('Concurrent B1');
    expect(serialized).toContain('Concurrent B2');

    const rows = await testDatabase.database.prisma.conversationMessage.findMany({
      where: { sessionId },
      orderBy: { sequence: 'asc' },
      select: { sequence: true },
    });
    expect(rows.map((row) => row.sequence)).toEqual([0, 1, 2, 3]);
  });

  it('updates lastActivityAt when messages are appended', async () => {
    const sessionStore = createStore();
    const sessionId = (await sessionStore.createSession()).sessionId;
    const before = await testDatabase.database.prisma.conversationSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { lastActivityAt: true },
    });

    await sessionStore.appendMessages(sessionId, [
      { role: 'user', content: 'Update activity.' },
    ]);

    const after = await testDatabase.database.prisma.conversationSession.findUniqueOrThrow({
      where: { id: sessionId },
      select: { lastActivityAt: true },
    });
    expect(after.lastActivityAt.getTime()).toBeGreaterThanOrEqual(
      before.lastActivityAt.getTime(),
    );
  });

  it('returns a safe database error when a connection cannot be established', async () => {
    const unavailable = createDatabaseClient(
      'postgresql://tablemate:tablemate@127.0.0.1:1/tablemate_test?connect_timeout=1',
    );

    await expect(unavailable.connect()).rejects.toBeInstanceOf(DatabaseError);
    await unavailable.disconnect().catch(() => undefined);
  });
});
