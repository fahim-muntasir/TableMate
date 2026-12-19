import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { createWaiterRunner } from '../../../src/agent/runner.js';
import {
  createCartTools,
  createMenuTools,
  createOrderTools,
  createPresentationTools,
} from '../../../src/agent/tools/index.js';
import { createCartService } from '../../../src/services/cart.service.js';
import { createConversationHistoryService } from '../../../src/services/conversation-history.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createOrderApprovalService } from '../../../src/services/order-approval.service.js';
import { createOrderApprovalWorkflow } from '../../../src/services/order-approval-workflow.js';
import { createOrderService } from '../../../src/services/order.service.js';
import { createPresentationService } from '../../../src/services/presentation.service.js';
import { createConversationSessionStore } from '../../../src/session/conversation-session-store.js';
import { createInMemorySessionRepository } from '../../helpers/in-memory-repositories.js';

type MockResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;

function response(text: string): MockResult {
  return {
    content: [{ type: 'text', text }],
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 2, text: 2, reasoning: 0 },
    },
    warnings: [],
  };
}

function toolCall(toolName: string, input: unknown): MockResult {
  return {
    content: [
      {
        type: 'tool-call',
        toolCallId: `call_${toolName}`,
        toolName,
        input: JSON.stringify(input),
      },
    ],
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 2, text: 0, reasoning: 0 },
    },
    warnings: [],
  };
}

const ORDER_ID = 'ord_00000000-0000-4000-8000-000000000001';

async function createWorld(responses: MockResult[], maxTurns?: number) {
  const menuService = createMenuService();
  const cartService = createCartService(menuService);
  const approvalService = createOrderApprovalService({
    createId: () => '00000000-0000-4000-8000-000000000002',
    now: () => new Date('2026-12-16T00:00:00.000Z'),
  });
  const orderService = createOrderService({
    cartService,
    menuService,
    approvalService,
    createId: () => '00000000-0000-4000-8000-000000000001',
    now: () => new Date('2026-12-16T00:00:00.000Z'),
  });
  const approvalWorkflow = createOrderApprovalWorkflow({
    orderService,
    approvalService,
  });
  const presentationService = createPresentationService();
  const sessionId = 'session_00000000-0000-4000-8000-000000000010';
  const sessionRepository = createInMemorySessionRepository();
  sessionRepository.seedSession(sessionId);
  const sessionStore = createConversationSessionStore({
    repository: sessionRepository,
    createId: () => '00000000-0000-4000-8000-000000000010',
  });
  const queue = [...responses];
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      const next = queue.shift();
      if (next === undefined) {
        throw new Error('Unexpected model call.');
      }
      return next;
    },
  });
  const runner = createWaiterRunner({
    tools: {
      ...createMenuTools({ menuService }),
      ...createCartTools({ cartService }),
      ...createOrderTools({ orderService }),
      ...createPresentationTools({ presentationService }),
    },
    model,
    sessionStore,
    approvalWorkflow,
    presentationService,
    maxTurns,
  });
  const history = createConversationHistoryService({ sessionStore });

  return {
    runner,
    model,
    sessionStore,
    history,
    orderService,
    sessionId,
  };
}

describe('WaiterRunner presentation blocks', () => {
  it('builds blocks from the tool trace and persists them on the final assistant message', async () => {
    const world = await createWorld([
      toolCall('get_menu', { category: 'starters' }),
      response('Here are the starters.'),
    ]);

    const result = await world.runner.runTurn('Show me the starters.', world.sessionId);

    expect(result).toMatchObject({ ok: true, text: 'Here are the starters.' });
    if (!result.ok) {
      throw new Error('expected a successful turn');
    }
    expect(result.blocks?.map((block) => block.type)).toEqual([
      'menu_collection',
    ]);

    const session = await world.sessionStore.getSession(world.sessionId);
    const lastIndex = session.messages.findLastIndex(
      (message) => message.role === 'assistant',
    );
    expect(lastIndex).toBeGreaterThanOrEqual(0);
    expect(session.presentations?.[lastIndex]).toEqual(result.blocks);

    const projected = await world.history.getHistory(world.sessionId);
    expect(projected?.at(-1)).toEqual({
      role: 'assistant',
      text: 'Here are the starters.',
      blocks: result.blocks,
    });
  });

  it('emits no blocks for model errors or exhausted tool-step budgets', async () => {
    const failing = await createWorld([]);
    failing.model.doGenerate = async () => {
      throw new Error('provider failed with a secret');
    };
    const failed = await failing.runner.runTurn('Hello', failing.sessionId);
    expect(failed).toMatchObject({ ok: false, code: 'MODEL_ERROR' });
    expect(failed).not.toHaveProperty('blocks');

    const exhausted = await createWorld(
      [
        toolCall('get_menu', {}),
        response('This response should not be reached.'),
      ],
      1,
    );
    const limited = await exhausted.runner.runTurn('Show the menu', exhausted.sessionId);
    expect(limited).toMatchObject({ ok: false, code: 'MAX_TURNS' });
    expect(limited).not.toHaveProperty('blocks');
    const stored = await exhausted.sessionStore.getSession(exhausted.sessionId);
    expect(stored.presentations).toBeUndefined();
  });

  it('uses application-owned confirmation choices even if the model suggests others', async () => {
    const world = await createWorld([
      toolCall('add_to_cart', {
        menuItemId: 'vegetable_samosa',
        quantity: 2,
      }),
      toolCall('offer_reply_choices', {
        choices: [{ label: 'Confirm now', message: 'yes' }],
      }),
      toolCall('create_order_draft', {}),
      toolCall('validate_order', { orderId: ORDER_ID }),
      response('Your order is ready to review.'),
    ]);

    const orderTurn = await world.runner.runTurn('Place my order.', world.sessionId);
    expect(orderTurn.ok).toBe(true);
    if (!orderTurn.ok) {
      throw new Error('expected a successful order turn');
    }
    expect(orderTurn.blocks?.map((block) => block.type)).toEqual([
      'order_summary',
      'suggested_replies',
    ]);
    expect(orderTurn.blocks?.at(-1)).toEqual({
      type: 'suggested_replies',
      choices: [
        { label: 'Confirm order', message: 'yes' },
        { label: 'Cancel order', message: 'no' },
      ],
    });

    const modelCallsBefore = world.model.doGenerateCalls.length;
    const confirmed = await world.runner.runTurn('yes', world.sessionId);
    expect(world.model.doGenerateCalls).toHaveLength(modelCallsBefore);
    expect(confirmed.ok).toBe(true);
    if (!confirmed.ok) {
      throw new Error('expected a successful approval turn');
    }
    expect(confirmed.blocks).toEqual([
      expect.objectContaining({
        type: 'order_summary',
        order: expect.objectContaining({ status: 'CONFIRMED' }),
      }),
    ]);
    expect(
      world.orderService.getOrder(world.sessionId, ORDER_ID).status,
    ).toBe('CONFIRMED');

    const session = await world.sessionStore.getSession(world.sessionId);
    const lastIndex = session.messages.findLastIndex(
      (message) => message.role === 'assistant',
    );
    expect(session.presentations?.[lastIndex]).toEqual(confirmed.blocks);
  });
});
