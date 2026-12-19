import { describe, expect, it } from 'vitest';
import {
  createCartTools,
  createMenuTools,
  createOrderTools,
  createPresentationTools,
} from '../../../src/agent/tools/index.js';
import type { ToolResult } from '../../../src/agent/tools/result.js';
import {
  PRESENTATION_MAX_BLOCKS,
  PRESENTATION_MAX_FOOD_CARDS,
  PRESENTATION_MAX_REPLY_CHOICES,
  type PresentationBlock,
} from '../../../src/domain/presentation.js';
import { createCartService } from '../../../src/services/cart.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createOrderApprovalService } from '../../../src/services/order-approval.service.js';
import { createOrderApprovalWorkflow } from '../../../src/services/order-approval-workflow.js';
import { createOrderService } from '../../../src/services/order.service.js';
import {
  createPresentationService,
  type PresentationToolTraceEntry,
} from '../../../src/services/presentation.service.js';

const SESSION_ID = 'session_00000000-0000-4000-8000-000000000001';

type ExecutableShape = {
  execute(input: unknown, options: {
    toolCallId: string;
    messages: unknown[];
    context: { sessionId: string } | Record<string, never>;
  }): Promise<ToolResult<unknown>> | ToolResult<unknown>;
};

async function invoke(
  tool: unknown,
  input: unknown,
  sessionId = SESSION_ID,
): Promise<ToolResult<unknown>> {
  const executable = tool as ExecutableShape;
  return await executable.execute(input, {
    toolCallId: 'call_presentation_test',
    messages: [],
    context: { sessionId },
  });
}

function createWorld() {
  let clock = Date.parse('2026-12-16T00:00:00.000Z');
  let nextId = 0;
  const nextUuid = () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`;
  const menuService = createMenuService();
  const cartService = createCartService(menuService);
  const approvalService = createOrderApprovalService({
    createId: nextUuid,
    now: () => new Date(clock),
  });
  const orderService = createOrderService({
    cartService,
    menuService,
    approvalService,
    createId: nextUuid,
    now: () => new Date(clock),
  });
  const approvalWorkflow = createOrderApprovalWorkflow({
    orderService,
    approvalService,
  });
  const presentationService = createPresentationService();
  const menuTools = createMenuTools({ menuService });
  const cartTools = createCartTools({ cartService });
  const orderTools = createOrderTools({ orderService });
  const presentationTools = createPresentationTools({ presentationService });

  return {
    menuService,
    cartService,
    orderService,
    approvalService,
    approvalWorkflow,
    presentationService,
    menuTools,
    cartTools,
    orderTools,
    presentationTools,
    advanceClock(ms: number) {
      clock += ms;
    },
  };
}

function entry(
  toolName: string,
  output: ToolResult<unknown>,
  input: unknown = {},
): PresentationToolTraceEntry {
  return { toolName, input, output };
}

describe('createPresentationService', () => {
  it('builds a menu collection from an authoritative get_menu result', async () => {
    const world = createWorld();
    const output = await invoke(world.menuTools.get_menu, { category: 'starters' });
    const blocks = world.presentationService.buildFromToolTrace([
      entry('get_menu', output, { category: 'starters' }),
    ]);

    expect(blocks).toHaveLength(1);
    const block = blocks[0] as Extract<PresentationBlock, { type: 'menu_collection' }>;
    expect(block.type).toBe('menu_collection');
    expect(block.title).toBe('Starters menu');
    expect(block.category).toBe('starters');
    expect(block.items.length).toBeGreaterThan(0);
    expect(block.items.every((item) => item.isVegetarian === item.dietaryTags.includes('vegetarian'))).toBe(true);
    expect(block.items.some((item) => item.isSpicy)).toBe(true);
    expect(block.truncated).toBe(false);
  });

  it('bounds menu cards and reports truncation', async () => {
    const world = createWorld();
    const output = await invoke(world.menuTools.get_menu, {});
    const blocks = world.presentationService.buildFromToolTrace([
      entry('get_menu', output, {}),
    ]);
    const block = blocks[0] as Extract<PresentationBlock, { type: 'menu_collection' }>;

    expect(block.items).toHaveLength(PRESENTATION_MAX_FOOD_CARDS);
    expect(block.truncated).toBe(true);
  });

  it('builds food cards from filter_menu and an info notice for an empty result', async () => {
    const world = createWorld();
    const filtered = await invoke(world.menuTools.filter_menu, { spicy: true });
    const cards = world.presentationService.buildFromToolTrace([
      entry('filter_menu', filtered, { spicy: true }),
    ]);
    expect(cards[0]?.type).toBe('food_cards');

    const empty = world.presentationService.buildFromToolTrace([
      entry('filter_menu', {
        ok: true,
        data: {
          items: [],
          count: 0,
          truncated: false,
          appliedFilters: {
            maxPriceCents: null,
            spicy: true,
            vegetarian: null,
            excludedIngredients: [],
          },
        },
      }, { spicy: true }),
    ]);
    expect(empty).toEqual([
      expect.objectContaining({ type: 'notice', tone: 'info' }),
    ]);
  });

  it('builds food details, availability notices, and reply choices', async () => {
    const world = createWorld();
    const detail = await invoke(world.menuTools.get_menu_item, {
      menuItemId: 'vegetable_samosa',
    });
    const availability = await invoke(world.menuTools.check_availability, {
      menuItemId: 'mutton_kacchi',
    });
    const choices = await invoke(world.presentationTools.offer_reply_choices, {
      choices: [
        { label: 'Show starters', message: 'Show me the starters.' },
        { label: 'Vegetarian dishes', message: 'Show me vegetarian dishes.' },
      ],
    });

    const blocks = world.presentationService.buildFromToolTrace([
      entry('get_menu_item', detail, { menuItemId: 'vegetable_samosa' }),
      entry('check_availability', availability, { menuItemId: 'mutton_kacchi' }),
      entry('offer_reply_choices', choices, {}),
    ]);

    expect(blocks.map((block) => block.type)).toEqual([
      'food_detail',
      'notice',
      'suggested_replies',
    ]);
    const foodDetail = blocks[0] as Extract<PresentationBlock, { type: 'food_detail' }>;
    expect(foodDetail.item.menuItemId).toBe('vegetable_samosa');
    expect(foodDetail.item.ingredients.length).toBeGreaterThan(0);
    const notice = blocks[1] as Extract<PresentationBlock, { type: 'notice' }>;
    expect(notice.tone).toBe('warning');
    expect(notice.text).toContain('unavailable');
  });

  it('builds cart and order summaries from successful tool results only', async () => {
    const world = createWorld();
    await invoke(world.cartTools.add_to_cart, {
      menuItemId: 'vegetable_samosa',
      quantity: 2,
    });
    const cart = await invoke(world.cartTools.get_cart, {});
    const draft = await invoke(world.orderTools.create_order_draft, {});
    const cartBlocks = world.presentationService.buildFromToolTrace([
      entry('get_cart', cart),
    ]);
    expect(cartBlocks[0]?.type).toBe('cart_summary');

    const draftData = draft.ok
      ? (draft.data as { orderId: string })
      : undefined;
    expect(draftData).toBeDefined();
    const validated = await invoke(world.orderTools.validate_order, {
      orderId: draftData!.orderId,
    });
    const pending = world.approvalWorkflow.getPendingOrder(SESSION_ID);
    expect(pending).toBeDefined();

    const blocks = world.presentationService.buildFromToolTrace(
      [
        entry('create_order_draft', draft),
        entry('validate_order', validated, { orderId: draftData!.orderId }),
      ],
      { pendingOrder: pending },
    );

    expect(blocks.map((block) => block.type)).toEqual([
      'order_summary',
      'suggested_replies',
    ]);
    const summary = blocks[0] as Extract<PresentationBlock, { type: 'order_summary' }>;
    expect(summary.order.orderId).toBe(pending!.orderId);
    expect(JSON.stringify(summary)).not.toContain(SESSION_ID);
    expect(JSON.stringify(summary)).not.toContain('confirmationId');
    const choices = blocks[1] as Extract<PresentationBlock, { type: 'suggested_replies' }>;
    expect(choices.choices.map((choice) => choice.message)).toEqual(['yes', 'no']);
  });

  it('ignores failed results, knowledge search, malformed payloads, and unknown tools', async () => {
    const world = createWorld();
    const blocks = world.presentationService.buildFromToolTrace([
      entry('get_menu', {
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: 'Failed.', retryable: true },
      }),
      entry('search_restaurant_knowledge', {
        ok: true,
        data: { results: [{ content: '<script>alert(1)</script>' }] },
      }),
      entry('get_menu_item', { ok: true, data: { item: { nope: true } } }),
      entry('add_to_cart', { ok: true, data: { totalCents: 'wrong' } }),
      entry('unknown_tool', { ok: true, data: { anything: true } }),
    ]);

    expect(blocks).toEqual([]);
  });

  it('replaces earlier blocks of the same family and keeps suggestions final', async () => {
    const world = createWorld();
    const first = await invoke(world.presentationTools.offer_reply_choices, {
      choices: [{ label: 'First', message: 'First message' }],
    });
    const second = await invoke(world.presentationTools.offer_reply_choices, {
      choices: [{ label: 'Second', message: 'Second message' }],
    });
    const menu = await invoke(world.menuTools.get_menu, {});

    const blocks = world.presentationService.buildFromToolTrace([
      entry('offer_reply_choices', first),
      entry('get_menu', menu),
      entry('offer_reply_choices', second),
    ]);

    expect(blocks.at(-1)).toEqual({
      type: 'suggested_replies',
      choices: [{ label: 'Second', message: 'Second message' }],
    });
    expect(blocks.filter((block) => block.type === 'suggested_replies')).toHaveLength(1);
    expect(blocks.length).toBeLessThanOrEqual(PRESENTATION_MAX_BLOCKS);
  });

  it('builds approval blocks without duplicating or inventing confirmation state', () => {
    const world = createWorld();
    world.cartService.addItem(SESSION_ID, 'vegetable_samosa', 2);
    const draft = world.orderService.createOrderDraft(SESSION_ID);
    world.orderService.validateOrder(SESSION_ID, draft.orderId);
    const pending = world.approvalWorkflow.getPendingOrder(SESSION_ID)!;

    const awaiting = world.presentationService.buildApprovalBlocks({
      kind: 'awaiting',
      order: pending,
    });
    expect(awaiting.map((block) => block.type)).toEqual([
      'order_summary',
      'suggested_replies',
    ]);

    const declined = world.presentationService.buildApprovalBlocks({
      kind: 'declined',
      orderId: draft.orderId,
    });
    expect(declined).toEqual([
      expect.objectContaining({ type: 'notice' }),
    ]);

    const resolved = world.presentationService.buildApprovalBlocks({
      kind: 'resolved',
      orderId: draft.orderId,
    });
    expect(resolved).toEqual([
      expect.objectContaining({ type: 'notice', tone: 'info' }),
    ]);

    const expired = world.presentationService.buildApprovalBlocks({
      kind: 'expired',
      orderId: draft.orderId,
    });
    expect(expired).toEqual([
      expect.objectContaining({ type: 'notice', tone: 'warning' }),
    ]);

    expect(
      world.presentationService.buildApprovalBlocks({ kind: 'missing' }),
    ).toEqual([]);
    expect(
      world.presentationService.buildApprovalBlocks({
        kind: 'failed',
        code: 'ORDER_STALE',
        message: 'The cart changed.',
      }),
    ).toEqual([]);

    const confirmation = world.approvalWorkflow.submitCustomerResponse(
      SESSION_ID,
      'yes',
    );
    expect(confirmation.kind).toBe('confirmed');
    if (confirmation.kind !== 'confirmed') {
      throw new Error('expected a confirmed order');
    }
    const confirmed = world.presentationService.buildApprovalBlocks({
      kind: 'confirmed',
      order: confirmation.order,
    });
    expect(confirmed.map((block) => block.type)).toEqual(['order_summary']);
  });

  it('validates standalone cart, order, and reply-choice inputs', () => {
    const world = createWorld();
    expect(world.presentationService.buildCartSummary(world.cartService.getCart(SESSION_ID))).toEqual([
      expect.objectContaining({ type: 'cart_summary' }),
    ]);
    expect(
      world.presentationService.buildCartSummary({ invalid: true } as never),
    ).toEqual([]);

    expect(world.presentationService.replyChoices([
      { label: 'Menu', message: 'Show me the menu.' },
    ])).toEqual({
      choices: [{ label: 'Menu', message: 'Show me the menu.' }],
    });

    expect(() =>
      world.presentationService.replyChoices(
        Array.from(
          { length: PRESENTATION_MAX_REPLY_CHOICES + 1 },
          (_, index) => ({ label: `Choice ${index}`, message: `Message ${index}` }),
        ),
      ),
    ).toThrow();
  });
});
