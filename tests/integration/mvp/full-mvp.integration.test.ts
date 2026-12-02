import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { createWaiterRunner } from '../../../src/agent/runner.js';
import { createCartTools, createMenuTools, createOrderTools } from '../../../src/agent/tools/index.js';
import { MENU_ITEMS } from '../../../src/data/menu.js';
import type { MenuItem } from '../../../src/domain/types.js';
import { createCartService } from '../../../src/services/cart.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createOrderApprovalService } from '../../../src/services/order-approval.service.js';
import { createOrderApprovalWorkflow } from '../../../src/services/order-approval-workflow.js';
import { createOrderService } from '../../../src/services/order.service.js';
import { createConversationSessionStore } from '../../../src/session/conversation-session-store.js';
import { createInMemorySessionRepository } from '../../helpers/in-memory-repositories.js';

type MockResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
const FIXED_NOW = new Date('2026-11-24T00:00:00.000Z');
const ORDER_ID = 'ord_00000000-0000-4000-8000-000000000001';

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

function call(toolName: string, input: Readonly<Record<string, unknown>> = {}): MockResult {
  return {
    content: [{ type: 'tool-call', toolCallId: `call_${toolName}`, toolName, input: JSON.stringify(input) }],
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 1, text: 0, reasoning: 0 },
    },
    warnings: [],
  };
}

function createWorld(menu: MenuItem[] = MENU_ITEMS.map((item) => ({ ...item }))): {
  readonly createRunner: (model: MockLanguageModelV4) => ReturnType<typeof createWaiterRunner>;
  readonly createSession: () => string;
  readonly menu: MenuItem[];
  readonly menuService: ReturnType<typeof createMenuService>;
  readonly cartService: ReturnType<typeof createCartService>;
  readonly orderService: ReturnType<typeof createOrderService>;
} {
  let sessionNumber = 1;
  let orderNumber = 1;
  let confirmationNumber = 1;
  const menuService = createMenuService(menu);
  const cartService = createCartService(menuService);
  const approvalService = createOrderApprovalService({
    createId: () => `00000000-0000-4000-8000-${String(confirmationNumber++).padStart(12, '0')}`,
    now: () => new Date(FIXED_NOW),
  });
  const orderService = createOrderService({
    cartService,
    menuService,
    approvalService,
    createId: () => `00000000-0000-4000-8000-${String(orderNumber++).padStart(12, '0')}`,
    now: () => new Date(FIXED_NOW),
  });
  const approvalWorkflow = createOrderApprovalWorkflow({ orderService, approvalService });
  const tools = {
    ...createMenuTools({ menuService }),
    ...createCartTools({ cartService }),
    ...createOrderTools({ orderService }),
  };
  const sessionRepository = createInMemorySessionRepository();
  const sessions = createConversationSessionStore({
    repository: sessionRepository,
    createId: () => `00000000-0000-4000-8000-${String(sessionNumber++).padStart(12, '0')}`,
  });

  return {
    createRunner: (model) => createWaiterRunner({
      tools,
      model,
      sessionStore: sessions,
      approvalWorkflow,
    }),
    createSession: () => {
      const sessionId = `session_00000000-0000-4000-8000-${String(sessionNumber++).padStart(12, '0')}`;
      sessionRepository.seedSession(sessionId);
      return sessionId;
    },
    menu,
    menuService,
    cartService,
    orderService,
  };
}

describe('Milestone 12 full MVP integration', () => {
  it('Scenario 1: creates a customer session and uses retrieved menu results for recommendations', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [call('filter_menu', { vegetarian: true }), response('Palak Paneer is one of the available vegetarian choices.')],
    });
    const world = createWorld();
    const sessionId = world.createSession();
    const runner = world.createRunner(model);

    const result = await runner.runTurn('Can you recommend vegetarian food?', sessionId);

    expect(result.ok).toBe(true);
    expect(model.doGenerateCalls).toHaveLength(2);
    expect(JSON.stringify(model.doGenerateCalls[1]?.prompt)).toContain('Palak Paneer');
    expect(result.ok && result.text).toContain('Palak Paneer');
    expect(world.cartService.getCart(sessionId).lines).toEqual([]);
  });

  it('Scenario 2: sends spicy and budget constraints to the menu tool and returns only matching backend data', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [call('filter_menu', { spicy: true, maxPriceCents: 30_000 }), response('No spicy items are available under BDT 300.')],
    });
    const world = createWorld();
    const sessionId = world.createSession();
    const result = await world.createRunner(model).runTurn('I want spicy food under 300 taka.', sessionId);

    expect(result.ok).toBe(true);
    expect(JSON.stringify(model.doGenerateCalls[1]?.prompt)).toContain('maxPriceCents');
    expect(JSON.stringify(model.doGenerateCalls[1]?.prompt)).toContain('"count":0');
    expect(result.ok && result.text).not.toContain('Chicken Biryani');
  });

  it('Scenario 3: adds multiple menu items through separate tool calls and calculates backend totals', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [
        call('add_to_cart', { menuItemId: 'vegetable_samosa', quantity: 2 }),
        call('add_to_cart', { menuItemId: 'palak_paneer', quantity: 1 }),
        response('I added two Vegetable Samosas and one Palak Paneer.'),
      ],
    });
    const world = createWorld();
    const sessionId = world.createSession();
    const result = await world.createRunner(model).runTurn('Add two samosas and one Palak Paneer.', sessionId);
    const cart = world.cartService.getCart(sessionId);

    expect(result.ok).toBe(true);
    expect(model.doGenerateCalls).toHaveLength(3);
    expect(cart.lines).toMatchObject([
      { menuItemId: 'vegetable_samosa', quantity: 2, unitPriceCents: 15_000, lineTotalCents: 30_000 },
      { menuItemId: 'palak_paneer', quantity: 1, unitPriceCents: 38_000, lineTotalCents: 38_000 },
    ]);
    expect(cart.totalCents).toBe(68_000);
  });

  it('Scenario 4: updates a cart quantity and removes a line through agent tools', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [
        call('update_cart_quantity', { menuItemId: 'vegetable_samosa', quantity: 3 }),
        response('I changed the samosas to three.'),
        call('remove_from_cart', { menuItemId: 'palak_paneer' }),
        response('I removed the Palak Paneer.'),
      ],
    });
    const world = createWorld();
    const sessionId = world.createSession();
    world.cartService.addItem(sessionId, 'vegetable_samosa', 1);
    world.cartService.addItem(sessionId, 'palak_paneer', 1);
    const runner = world.createRunner(model);

    await runner.runTurn('Make the samosas three.', sessionId);
    await runner.runTurn('Remove the Palak Paneer.', sessionId);
    const cart = world.cartService.getCart(sessionId);

    expect(model.doGenerateCalls).toHaveLength(4);
    expect(cart.lines).toMatchObject([{ menuItemId: 'vegetable_samosa', quantity: 3 }]);
    expect(cart.totalCents).toBe(45_000);
    expect(JSON.stringify(model.doGenerateCalls[2]?.prompt)).toContain('Make the samosas three');
  });

  it('Scenario 5: prepares and presents a complete order summary from authoritative order data', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [
        call('get_cart'), call('create_order_draft'), call('validate_order', { orderId: ORDER_ID }),
        response('The order is ready for review.'),
      ],
    });
    const world = createWorld();
    const sessionId = world.createSession();
    world.cartService.addItem(sessionId, 'chicken_shashlik', 2);
    const result = await world.createRunner(model).runTurn('Please prepare my order summary.', sessionId);
    const order = world.orderService.getOrder(sessionId, ORDER_ID);

    expect(result.ok).toBe(true);
    expect(result.ok && result.text).toContain('Chicken Shashlik x 2');
    expect(result.ok && result.text).toContain('Total: BDT 640.00.');
    expect(result.ok && result.text).toContain('reply yes/y to confirm or no/n to cancel');
    expect(order.status).toBe('PENDING_CONFIRMATION');
    expect(model.doGenerateCalls).toHaveLength(4);
  });

  it('Scenario 6: rejects an order without clearing the customer cart', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [call('get_cart'), call('create_order_draft'), call('validate_order', { orderId: ORDER_ID }), response('Review the summary.')],
    });
    const world = createWorld();
    const sessionId = world.createSession();
    world.cartService.addItem(sessionId, 'vegetable_samosa', 1);
    const runner = world.createRunner(model);
    await runner.runTurn('Prepare this order.', sessionId);

    const rejected = await runner.runTurn('no', sessionId);

    expect(rejected.ok && rejected.text).toContain('cancelled that pending order');
    expect(world.orderService.getOrder(sessionId, ORDER_ID).status).toBe('CANCELLED');
    expect(world.cartService.getCart(sessionId).itemCount).toBe(1);
    expect(model.doGenerateCalls).toHaveLength(4);
  });

  it('Scenario 7: confirms an order only after the direct customer approval and then clears the cart', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [call('get_cart'), call('create_order_draft'), call('validate_order', { orderId: ORDER_ID }), response('Please review the order.')],
    });
    const world = createWorld();
    const sessionId = world.createSession();
    world.cartService.addItem(sessionId, 'vegetable_samosa', 2);
    const runner = world.createRunner(model);
    await runner.runTurn('Prepare the order.', sessionId);

    const confirmed = await runner.runTurn('yes', sessionId);

    expect(confirmed.ok && confirmed.text).toContain('Your order is confirmed.');
    expect(world.orderService.getOrder(sessionId, ORDER_ID).status).toBe('CONFIRMED');
    expect(world.cartService.getCart(sessionId).lines).toEqual([]);
    expect(model.doGenerateCalls).toHaveLength(4);
  });

  it('Scenario 8: treats repeated confirmation as resolved without creating another order', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [call('get_cart'), call('create_order_draft'), call('validate_order', { orderId: ORDER_ID }), response('Please review the order.')],
    });
    const world = createWorld();
    const sessionId = world.createSession();
    world.cartService.addItem(sessionId, 'vegetable_samosa', 1);
    const runner = world.createRunner(model);
    await runner.runTurn('Prepare the order.', sessionId);
    const first = await runner.runTurn('yes', sessionId);
    const duplicate = await runner.runTurn('yes', sessionId);

    expect(first.ok && first.text).toContain('Your order is confirmed.');
    expect(duplicate.ok && duplicate.text).toContain('already been resolved');
    expect(world.orderService.getOrder(sessionId, ORDER_ID).status).toBe('CONFIRMED');
    expect(model.doGenerateCalls).toHaveLength(4);
  });

  it('Scenario 9: serves concurrent customer sessions without mixing history or cart contents', async () => {
    const world = createWorld();
    const sessionA = world.createSession();
    const sessionB = world.createSession();
    const modelA = new MockLanguageModelV4({
      doGenerate: [call('add_to_cart', { menuItemId: 'vegetable_samosa', quantity: 2 }), response('Added samosas.')],
    });
    const modelB = new MockLanguageModelV4({
      doGenerate: [call('add_to_cart', { menuItemId: 'palak_paneer', quantity: 1 }), response('Added Palak Paneer.')],
    });
    const runnerA = world.createRunner(modelA);
    const runnerB = world.createRunner(modelB);

    const [resultA, resultB] = await Promise.all([
      runnerA.runTurn('Add two samosas.', sessionA),
      runnerB.runTurn('Add Palak Paneer.', sessionB),
    ]);

    expect(resultA.ok).toBe(true);
    expect(resultB.ok).toBe(true);
    expect(world.cartService.getCart(sessionA).lines.map((line) => line.menuItemId)).toEqual(['vegetable_samosa']);
    expect(world.cartService.getCart(sessionB).lines.map((line) => line.menuItemId)).toEqual(['palak_paneer']);
    expect(JSON.stringify(modelA.doGenerateCalls[0]?.prompt)).not.toContain('Add Palak Paneer.');
    expect(JSON.stringify(modelB.doGenerateCalls[0]?.prompt)).not.toContain('Add two samosas.');
  });

  it('Scenario 10: rejects confirmation if an item becomes unavailable while the order is pending', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [call('get_cart'), call('create_order_draft'), call('validate_order', { orderId: ORDER_ID }), response('Please review the order.')],
    });
    const mutableMenu = MENU_ITEMS.map((item) => ({ ...item }));
    const world = createWorld(mutableMenu);
    const sessionId = world.createSession();
    world.cartService.addItem(sessionId, 'chicken_shashlik', 1);
    const runner = world.createRunner(model);
    const draft = await runner.runTurn('Prepare my order.', sessionId);
    expect(draft.ok && draft.text).toContain('Chicken Shashlik x 1');
    expect(world.orderService.getOrder(sessionId, ORDER_ID).status).toBe('PENDING_CONFIRMATION');

    const item = mutableMenu.find((entry) => entry.id === 'chicken_shashlik');
    if (item === undefined) throw new Error('Expected fixture menu item');
    item.isAvailable = false;

    const confirmation = await runner.runTurn('yes', sessionId);

    expect(confirmation.ok).toBe(false);
    expect(confirmation.text).toContain('not available');
    expect(world.orderService.getOrder(sessionId, ORDER_ID).status).toBe('CANCELLED');
    expect(world.cartService.getCart(sessionId).itemCount).toBe(1);
    expect(model.doGenerateCalls).toHaveLength(4);
  });

  it('Error handling: rejects missing, malformed, and unknown sessions before calling the model', async () => {
    const model = new MockLanguageModelV4({ doGenerate: [response('unused')] });
    const world = createWorld();
    const runner = world.createRunner(model);

    const missing = await runner.runTurn('Hello');
    const malformed = await runner.runTurn('Hello', 'not-a-session');
    const unknown = await runner.runTurn(
      'Hello',
      'session_ffffffff-ffff-4fff-8fff-ffffffffffff',
    );

    expect(missing).toMatchObject({ ok: false, code: 'INVALID_SESSION' });
    expect(malformed).toMatchObject({ ok: false, code: 'INVALID_SESSION' });
    expect(unknown).toMatchObject({ ok: false, code: 'SESSION_NOT_FOUND' });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it('Error handling: returns the empty-cart tool error and creates no order', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [
        call('get_cart'),
        call('create_order_draft'),
        response('Your cart is empty, so there is nothing to order.'),
      ],
    });
    const world = createWorld();
    const sessionId = world.createSession();
    const result = await world.createRunner(model).runTurn('Place my order.', sessionId);

    expect(result.ok).toBe(true);
    expect(model.doGenerateCalls).toHaveLength(3);
    expect(JSON.stringify(model.doGenerateCalls[2]?.prompt)).toContain('CART_EMPTY');
    expect(world.cartService.getCart(sessionId).lines).toEqual([]);
    expect(() => world.orderService.getOrder(sessionId, ORDER_ID)).toThrowError(
      expect.objectContaining({ code: 'ORDER_NOT_FOUND' }),
    );
  });

  it('Error handling: does not expose another session order through the order tool', async () => {
    const world = createWorld();
    const sessionA = world.createSession();
    const sessionB = world.createSession();
    world.cartService.addItem(sessionA, 'vegetable_samosa', 1);

    const modelA = new MockLanguageModelV4({
      doGenerate: [
        call('get_cart'),
        call('create_order_draft'),
        call('validate_order', { orderId: ORDER_ID }),
        response('Please review the order.'),
      ],
    });
    await world.createRunner(modelA).runTurn('Prepare my order.', sessionA);
    expect(world.orderService.getOrder(sessionA, ORDER_ID).status).toBe(
      'PENDING_CONFIRMATION',
    );

    const modelB = new MockLanguageModelV4({
      doGenerate: [
        call('get_order', { orderId: ORDER_ID }),
        response('I could not find that order for this conversation.'),
      ],
    });
    const resultB = await world
      .createRunner(modelB)
      .runTurn(`Show order ${ORDER_ID}.`, sessionB);

    expect(resultB.ok).toBe(true);
    expect(JSON.stringify(modelB.doGenerateCalls[1]?.prompt)).toContain(
      'ORDER_NOT_FOUND',
    );
    expect(world.cartService.getCart(sessionB).lines).toEqual([]);
    expect(world.cartService.getCart(sessionA).itemCount).toBe(1);
    expect(world.orderService.getOrder(sessionA, ORDER_ID).status).toBe(
      'PENDING_CONFIRMATION',
    );
  });

  it('Error handling: maps a provider failure to a safe message without leaking details', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: () => {
        throw new Error(
          'provider failed with sk-test-placeholder at C:\\secret\\provider.js',
        );
      },
    });
    const world = createWorld();
    const sessionId = world.createSession();
    const result = await world.createRunner(model).runTurn('Hello', sessionId);

    expect(result).toMatchObject({ ok: false, code: 'MODEL_ERROR' });
    expect(result.text).not.toContain('sk-test-placeholder');
    expect(result.text).not.toContain('C:\\secret');
    expect(result.text).not.toContain('provider.js');
  });
});
