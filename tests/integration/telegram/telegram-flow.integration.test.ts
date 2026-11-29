import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { createWaiterRunner } from '../../../src/agent/runner.js';
import { createCartTools, createMenuTools, createOrderTools } from '../../../src/agent/tools/index.js';
import { createCartService } from '../../../src/services/cart.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createOrderApprovalService } from '../../../src/services/order-approval.service.js';
import { createOrderApprovalWorkflow } from '../../../src/services/order-approval-workflow.js';
import { createOrderService } from '../../../src/services/order.service.js';
import { createConversationSessionStore } from '../../../src/session/conversation-session-store.js';
import { createTelegramMessageHandler } from '../../../src/telegram/message-handler.js';
import { createTelegramSessionRegistry } from '../../../src/telegram/session-registry.js';

type MockResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;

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

function createHarness(model: MockLanguageModelV4) {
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
  };
  const sessionStore = createConversationSessionStore({
    createId: () => `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
  });
  const runner = createWaiterRunner({
    tools,
    model,
    sessionStore,
    approvalWorkflow,
  });
  const sessionRegistry = createTelegramSessionRegistry({ sessionStore, cartService });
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

    const firstSession = sessionStore.getSession(sessionRegistry.getSessionId(1001));
    const secondSession = sessionStore.getSession(sessionRegistry.getSessionId(1002));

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

  it('isolates carts between Telegram users', () => {
    const model = new MockLanguageModelV4({ doGenerate: [] });
    const { cartService, sessionRegistry } = createHarness(model);
    const firstSession = sessionRegistry.getSessionId(1001);
    const secondSession = sessionRegistry.getSessionId(1002);

    cartService.addItem(firstSession, 'vegetable_samosa', 2);

    expect(cartService.getCart(firstSession).itemCount).toBe(2);
    expect(cartService.getCart(secondSession).itemCount).toBe(0);
  });

  it('starts a clean conversation after /reset', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [response('First reply.'), response('Fresh reply.')],
    });
    const { handler, sessionStore, sessionRegistry } = createHarness(model);
    const oldSessionId = sessionRegistry.getSessionId(1001);

    await handler.handle(message('Hello', 1001));
    await handler.handle(message('/reset', 1001));
    await handler.handle(message('Start again', 1001));

    const newSessionId = sessionRegistry.getSessionId(1001);
    expect(newSessionId).not.toBe(oldSessionId);
    expect(sessionStore.getSession(newSessionId).messages.map((entry) => entry.role)).toEqual([
      'user',
      'assistant',
    ]);
    expect(() => sessionStore.getSession(oldSessionId)).toThrow();
  });
});
