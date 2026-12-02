import { PassThrough } from 'node:stream';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { createWaiterRunner } from '../../../src/agent/runner.js';
import { createCartTools, createMenuTools, createOrderTools } from '../../../src/agent/tools/index.js';
import { runRepl } from '../../../src/cli/repl.js';
import { createCartService } from '../../../src/services/cart.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createOrderApprovalService } from '../../../src/services/order-approval.service.js';
import { createOrderApprovalWorkflow } from '../../../src/services/order-approval-workflow.js';
import { createOrderService } from '../../../src/services/order.service.js';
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

function toolCall(toolName: string, input: string): MockResult {
  return {
    content: [{ type: 'tool-call', toolCallId: `call_${toolName}`, toolName, input }],
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 2, text: 0, reasoning: 0 },
    },
    warnings: [],
  };
}

function createWorld() {
  const menuService = createMenuService();
  const cartService = createCartService(menuService);
  const approvalService = createOrderApprovalService({
    createId: () => '00000000-0000-4000-8000-000000000002',
    now: () => new Date('2026-11-23T00:00:00.000Z'),
  });
  const orderService = createOrderService({
    cartService,
    menuService,
    approvalService,
    createId: () => '00000000-0000-4000-8000-000000000001',
    now: () => new Date('2026-11-23T00:00:00.000Z'),
  });
  const approvalWorkflow = createOrderApprovalWorkflow({ orderService, approvalService });
  const sessionRepository = createInMemorySessionRepository();
  const sessionId = 'session_00000000-0000-4000-8000-000000000010';
  sessionRepository.seedSession(sessionId);
  const sessionStore = createConversationSessionStore({
    repository: sessionRepository,
    createId: () => '00000000-0000-4000-8000-000000000010',
  });
  const model = new MockLanguageModelV4({
    doGenerate: [
      toolCall('add_to_cart', JSON.stringify({ menuItemId: 'vegetable_samosa', quantity: 2 })),
      response('I added two vegetable samosas.'),
      toolCall('get_cart', '{}'),
      toolCall('create_order_draft', '{}'),
      toolCall('validate_order', JSON.stringify({ orderId: 'ord_00000000-0000-4000-8000-000000000001' })),
      response('The order summary is ready.'),
    ],
  });
  const runner = createWaiterRunner({
    tools: {
      ...createMenuTools({ menuService }),
      ...createCartTools({ cartService }),
      ...createOrderTools({ orderService }),
    },
    model,
    sessionStore,
    approvalWorkflow,
  });
  const input = new PassThrough();
  const output = new PassThrough();
  let outputText = '';
  output.setEncoding('utf8');
  output.on('data', (chunk: string) => { outputText += chunk; });

  return {
    input,
    output,
    outputText: () => outputText,
    sessionId,
    sessionStore,
    cartService,
    orderService,
    model,
    runner,
  };
}

describe('interactive TableMate workflow', () => {
  it('carries a customer conversation from cart additions through order confirmation', async () => {
    const world = createWorld();
    world.input.end('Add two vegetable samosas.\nPlace my order.\nyes\n/exit\n');

    await runRepl({
      runner: world.runner,
      cartService: world.cartService,
      sessionId: world.sessionId,
      input: world.input,
      output: world.output,
    });

    const text = world.outputText();
    expect(text).toContain('Welcome to TableMate Bistro.');
    expect(text).toContain('Vegetable Samosa x 2');
    expect(text).toContain('Total: BDT 300.00');
    expect(text).toContain('Please reply yes/y to confirm or no/n to cancel.');
    expect(text).toContain('Your order is confirmed.');
    expect(text).toContain('Cart is empty.');
    expect(world.orderService.getOrder(world.sessionId, 'ord_00000000-0000-4000-8000-000000000001').status).toBe('CONFIRMED');
    expect(world.cartService.getCart(world.sessionId).lines).toEqual([]);
    expect(world.model.doGenerateCalls).toHaveLength(6);
    expect((await world.sessionStore.getSession(world.sessionId)).messages.length).toBeGreaterThan(0);
  });

  it('routes a direct customer decline through the app and keeps the cart', async () => {
    const world = createWorld();
    world.input.end('Add two vegetable samosas.\nPlace my order.\nno\n/exit\n');

    await runRepl({
      runner: world.runner,
      cartService: world.cartService,
      sessionId: world.sessionId,
      input: world.input,
      output: world.output,
    });

    expect(world.outputText()).toContain('cancelled that pending order');
    expect(world.orderService.getOrder(world.sessionId, 'ord_00000000-0000-4000-8000-000000000001').status).toBe('CANCELLED');
    expect(world.cartService.getCart(world.sessionId).itemCount).toBe(2);
    expect(world.model.doGenerateCalls).toHaveLength(6);
  });
});
