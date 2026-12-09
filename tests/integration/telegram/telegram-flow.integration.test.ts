import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { createWaiterRunner } from '../../../src/agent/runner.js';
import { createCartTools, createKnowledgeTools, createMenuTools, createOrderTools } from '../../../src/agent/tools/index.js';
import { createCartService } from '../../../src/services/cart.service.js';
import { createCustomerSessionService } from '../../../src/services/customer-session.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createOrderApprovalService } from '../../../src/services/order-approval.service.js';
import { createOrderApprovalWorkflow } from '../../../src/services/order-approval-workflow.js';
import { createOrderService } from '../../../src/services/order.service.js';
import { createConversationSessionStore } from '../../../src/session/conversation-session-store.js';
import { createTelegramMessageHandler } from '../../../src/telegram/message-handler.js';
import { createTelegramSessionRegistry } from '../../../src/telegram/session-registry.js';
import type { RetrievedKnowledgeChunk } from '../../../src/domain/retrieval.js';
import type { KnowledgeRetrievalService } from '../../../src/services/knowledge-retrieval.service.js';
import {
  createInMemoryCustomerRepository,
  createInMemorySessionRepository,
} from '../../helpers/in-memory-repositories.js';

type MockResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;

const RESTAURANT = 'tablemate_bistro';

const POLICY_CHUNK: RetrievedKnowledgeChunk = {
  chunkId: 'chunk_takeaway',
  content:
    'Takeaway orders are allowed for most menu items, but packaging fees may apply.',
  similarity: 0.87,
  restaurantId: RESTAURANT,
  documentId: 'doc_takeaway',
  documentKey: 'takeaway_policy',
  documentTitle: 'Takeaway policy',
  categoryId: 'category_delivery',
  categoryKey: 'delivery_takeaway',
  categoryName: 'Delivery and Takeaway',
  source: 'restaurant-handbook',
  chunkIndex: 0,
  version: 1,
  metadata: { source: 'restaurant-handbook' },
};

interface RetrievalStub extends KnowledgeRetrievalService {
  readonly calls: ReadonlyArray<{ restaurantId: string; query: string }>;
}

function createRetrievalStub(
  resolve: () => Promise<readonly RetrievedKnowledgeChunk[]> = async () => [
    POLICY_CHUNK,
  ],
): RetrievalStub {
  const calls: Array<{ restaurantId: string; query: string }> = [];
  return {
    calls,
    async search(restaurantId, query) {
      calls.push({ restaurantId, query });
      return resolve();
    },
  };
}

function response(text: string): MockResult {
  return {
    content: [{ type: 'text' as const, text }],
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 2, text: 2, reasoning: 0 },
    },
    warnings: [],
  };
}

function toolCall(toolName: string, input: string): MockResult {
  return {
    content: [{ type: 'tool-call' as const, toolCallId: 'call_1', toolName, input }],
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 2, text: 0, reasoning: 0 },
    },
    warnings: [],
  };
}

function createHarness(
  model: MockLanguageModelV4,
  retrievalService: KnowledgeRetrievalService = createRetrievalStub(),
) {
  let nextId = 1;
  const menuService = createMenuService();
  const cartService = createCartService(menuService);
  const approvalService = createOrderApprovalService({
    createId: () => `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
    now: () => new Date('2026-11-29T00:00:00.000Z'),
  });
  const orderService = createOrderService({
    cartService,
    menuService,
    approvalService,
    createId: () => `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
    now: () => new Date('2026-11-29T00:00:00.000Z'),
  });
  const approvalWorkflow = createOrderApprovalWorkflow({ orderService, approvalService });
  const tools = {
    ...createMenuTools({ menuService }),
    ...createCartTools({ cartService }),
    ...createOrderTools({ orderService }),
    ...createKnowledgeTools({
      retrievalService,
      restaurantId: RESTAURANT,
    }),
  };
  const sessionRepository = createInMemorySessionRepository();
  const customerRepository = createInMemoryCustomerRepository();
  const sessionStore = createConversationSessionStore({
    repository: sessionRepository,
    createId: () => `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
  });
  const runner = createWaiterRunner({
    tools,
    model,
    sessionStore,
    approvalWorkflow,
  });
  const customerSessionService = createCustomerSessionService({
    customerRepository,
    sessionRepository,
    sessionStore,
    cartService,
  });
  const sessionRegistry = createTelegramSessionRegistry({ customerSessionService });
  const handler = createTelegramMessageHandler({ runner, sessionRegistry });
  return { handler, sessionStore, sessionRegistry, cartService };
}

function message(text: string, telegramUserId: number) {
  return { telegramUserId, chatType: 'private', text };
}

describe('Telegram flow integration', () => {
  it('keeps conversation history per Telegram user across messages', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [
        response('Hello from TableMate.'),
        response('Hi to the second guest.'),
        response('Welcome back.'),
      ],
    });
    const { handler, sessionStore, sessionRegistry } = createHarness(model);

    await expect(handler.handle(message('Hello', 1001))).resolves.toBe(
      'Hello from TableMate.',
    );
    await expect(handler.handle(message('Hi', 1002))).resolves.toBe(
      'Hi to the second guest.',
    );
    await expect(handler.handle(message('Again', 1001))).resolves.toBe(
      'Welcome back.',
    );

    const firstSession = await sessionStore.getSession(
      await sessionRegistry.getSessionId(1001),
    );
    const secondSession = await sessionStore.getSession(
      await sessionRegistry.getSessionId(1002),
    );

    expect(firstSession.messages.map((entry) => entry.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    expect(secondSession.messages.map((entry) => entry.role)).toEqual([
      'user',
      'assistant',
    ]);
    expect(JSON.stringify(firstSession.messages)).toContain('Hello');
    expect(JSON.stringify(firstSession.messages)).toContain('Again');
    expect(JSON.stringify(secondSession.messages)).not.toContain('Hello');
  });

  it('isolates carts between Telegram users', async () => {
    const model = new MockLanguageModelV4({ doGenerate: [] });
    const { cartService, sessionRegistry } = createHarness(model);
    const firstSession = await sessionRegistry.getSessionId(1001);
    const secondSession = await sessionRegistry.getSessionId(1002);

    cartService.addItem(firstSession, 'vegetable_samosa', 2);

    expect(cartService.getCart(firstSession).itemCount).toBe(2);
    expect(cartService.getCart(secondSession).itemCount).toBe(0);
  });

  it('starts a clean conversation after /reset', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [response('First reply.'), response('Fresh reply.')],
    });
    const { handler, sessionStore, sessionRegistry } = createHarness(model);
    const oldSessionId = await sessionRegistry.getSessionId(1001);

    await handler.handle(message('Hello', 1001));
    await handler.handle(message('/reset', 1001));
    await handler.handle(message('Start again', 1001));

    const newSessionId = await sessionRegistry.getSessionId(1001);
    expect(newSessionId).not.toBe(oldSessionId);
    expect(
      (await sessionStore.getSession(newSessionId)).messages.map(
        (entry) => entry.role,
      ),
    ).toEqual(['user', 'assistant']);
    await expect(sessionStore.getSession(oldSessionId)).rejects.toThrow();
  });

  it('answers a Telegram knowledge question and keeps the user session isolated', async () => {
    const retrieval = createRetrievalStub();
    const model = new MockLanguageModelV4({
      doGenerate: [
        toolCall(
          'search_restaurant_knowledge',
          JSON.stringify({ query: 'takeaway policy' }),
        ),
        response('Takeaway is allowed for most items; packaging fees may apply.'),
        response('Hello from the second guest.'),
      ],
    });
    const { handler, sessionStore, sessionRegistry } = createHarness(model, retrieval);

    const reply = await handler.handle(
      message('Do you allow takeaway orders?', 1001),
    );

    expect(reply).toContain('Takeaway is allowed');
    expect(retrieval.calls).toEqual([
      { restaurantId: RESTAURANT, query: 'takeaway policy' },
    ]);

    const firstSession = await sessionStore.getSession(
      await sessionRegistry.getSessionId(1001),
    );
    expect(JSON.stringify(firstSession.messages)).toContain(
      'Takeaway orders are allowed',
    );

    await handler.handle(message('Hello', 1002));
    const secondSession = await sessionStore.getSession(
      await sessionRegistry.getSessionId(1002),
    );
    expect(JSON.stringify(secondSession.messages)).not.toContain(
      'Do you allow takeaway orders?',
    );
  });
});
