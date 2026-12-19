import {
  messageHistoryDataSchema,
  messageReplyDataSchema,
  successEnvelopeSchema,
} from '@tablemate/contracts';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it } from 'vitest';
import { createWaiterRunner } from '../../../src/agent/runner.js';
import {
  createCartTools,
  createMenuTools,
  createOrderTools,
  createPresentationTools,
} from '../../../src/agent/tools/index.js';
import { createCartService } from '../../../src/services/cart.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createOrderApprovalService } from '../../../src/services/order-approval.service.js';
import { createOrderApprovalWorkflow } from '../../../src/services/order-approval-workflow.js';
import {
  createOrderService,
  type OrderService,
} from '../../../src/services/order.service.js';
import { createPresentationService } from '../../../src/services/presentation.service.js';
import { createTestHttpApp, type TestHttpApp } from '../../helpers/http-app.js';
import {
  createWebGuestHarness,
  type WebGuestHarness,
} from '../../helpers/web-guest-harness.js';

const replyEnvelopeSchema = successEnvelopeSchema(messageReplyDataSchema);
const historyEnvelopeSchema = successEnvelopeSchema(messageHistoryDataSchema);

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

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

interface PresentationWorld {
  readonly harness: WebGuestHarness;
  readonly cookie: string;
  readonly sessionId: string;
  readonly model: MockLanguageModelV4;
  readonly orderId: string;
  readonly orderService: OrderService;
}

async function createWorld(
  responses: MockResult[],
  onModelCall?: () => void,
): Promise<PresentationWorld> {
  const harness = createWebGuestHarness();
  const menuService = createMenuService();
  const cartService = harness.cartService;
  const orderService = createOrderService({
    cartService,
    menuService,
    approvalService: harness.approvalService,
    createId: () => '00000000-0000-4000-8000-000000000001',
    now: () => new Date('2026-12-16T00:00:00.000Z'),
  });
  const approvalWorkflow = createOrderApprovalWorkflow({
    orderService,
    approvalService: harness.approvalService,
  });
  const presentationService = createPresentationService();
  const tools = {
    ...createMenuTools({ menuService }),
    ...createCartTools({ cartService }),
    ...createOrderTools({ orderService }),
    ...createPresentationTools({ presentationService }),
  };
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      onModelCall?.();
      const next = responses.shift();
      if (next === undefined) {
        throw new Error(`Unexpected model call: ${JSON.stringify(options.prompt).slice(0, 200)}`);
      }
      return next;
    },
  });
  const runner = createWaiterRunner({
    tools,
    model,
    sessionStore: harness.sessionStore,
    approvalWorkflow,
    presentationService,
  });

  httpApp = await createTestHttpApp({
    webGuestSessions: harness.service,
    guestCookie: harness.cookie,
    runner,
    conversationHistory: harness.conversationHistory,
  });

  const cookie = harness.cookie
    .serialize(harness.cookie.createGuestId())
    .split(';')[0] ?? '';
  const created = await httpApp.app.inject({
    method: 'POST',
    url: '/api/v1/sessions',
    headers: { cookie },
  });
  expect(created.statusCode).toBe(200);
  const sessionId = [...harness.sessionRepository.sessions.keys()][0];
  if (sessionId === undefined) {
    throw new Error('expected an active session');
  }

  return {
    harness,
    cookie,
    sessionId,
    model,
    orderId: 'ord_00000000-0000-4000-8000-000000000001',
    orderService,
  };
}

async function send(world: PresentationWorld, message: string) {
  return httpApp!.app.inject({
    method: 'POST',
    url: '/api/v1/messages',
    headers: { cookie: world.cookie },
    payload: { message },
  });
}

async function history(world: PresentationWorld) {
  const response = await httpApp!.app.inject({
    method: 'GET',
    url: '/api/v1/messages',
    headers: { cookie: world.cookie },
  });
  expect(response.statusCode).toBe(200);
  return historyEnvelopeSchema.parse(response.json()).data.messages;
}

describe('HTTP conversation presentation blocks', () => {
  it('returns backend menu blocks authored from tool results and persists them in history', async () => {
    const world = await createWorld([
      toolCall('get_menu', { category: 'starters' }),
      response('<b>Here are the starters.</b>'),
    ]);

    const reply = await send(world, 'Show me the starters.');
    expect(reply.statusCode).toBe(200);
    const message = replyEnvelopeSchema.parse(reply.json()).data.message;
    expect(message.text).toBe('<b>Here are the starters.</b>');
    expect(message.blocks?.map((block) => block.type)).toEqual([
      'menu_collection',
    ]);
    const collection = message.blocks?.[0];
    expect(collection).toMatchObject({
      type: 'menu_collection',
      category: 'starters',
    });

    const stored = await history(world);
    expect(stored).toHaveLength(2);
    expect(stored[0]).toEqual({ role: 'user', text: 'Show me the starters.' });
    expect(stored[1]).toEqual(message);
  });

  it('omits blocks for plain prose replies and keeps plain history unchanged', async () => {
    const world = await createWorld([response('Welcome. How can I help?')]);

    const reply = await send(world, 'Hello');
    const message = replyEnvelopeSchema.parse(reply.json()).data.message;

    expect(message).toEqual({
      role: 'assistant',
      text: 'Welcome. How can I help?',
    });
    expect(message).not.toHaveProperty('blocks');
    expect(await history(world)).toEqual([
      { role: 'user', text: 'Hello' },
      { role: 'assistant', text: 'Welcome. How can I help?' },
    ]);
  });

  it('attaches one authoritative pending order summary and confirmation choices without exposing confirmation tokens', async () => {
    const world = await createWorld([
      toolCall('add_to_cart', { menuItemId: 'vegetable_samosa', quantity: 2 }),
      toolCall('create_order_draft', {}),
      toolCall('validate_order', { orderId: 'ord_00000000-0000-4000-8000-000000000001' }),
      response('Your order is ready to review.'),
    ]);

    const reply = await send(world, 'Place my order.');
    expect(reply.statusCode).toBe(200);
    const message = replyEnvelopeSchema.parse(reply.json()).data.message;
    expect(message.text).toContain('Order summary');
    expect(message.text).toContain('reply yes/y');
    expect(message.blocks?.map((block) => block.type)).toEqual([
      'order_summary',
      'suggested_replies',
    ]);
    expect(
      message.blocks?.filter((block) => block.type === 'order_summary'),
    ).toHaveLength(1);
    expect(reply.body).not.toContain(world.sessionId);
    expect(reply.body).not.toContain('confirmationId');
    expect(reply.body).not.toContain('cartFingerprint');

    const stored = await history(world);
    const assistantMessages = stored.filter((entry) => entry.role === 'assistant');
    expect(assistantMessages.at(-1)?.blocks).toEqual(message.blocks);

    const confirmationsBefore = world.model.doGenerateCalls.length;
    const confirmation = await send(world, 'yes');
    expect(confirmation.statusCode).toBe(200);
    const confirmed = replyEnvelopeSchema.parse(confirmation.json()).data.message;
    expect(confirmed.text).toContain('Your order is confirmed.');
    expect(confirmed.blocks?.map((block) => block.type)).toEqual([
      'order_summary',
    ]);
    const confirmedBlock = confirmed.blocks?.[0];
    expect(confirmedBlock).toMatchObject({
      type: 'order_summary',
      order: { status: 'CONFIRMED' },
    });
    expect(world.model.doGenerateCalls).toHaveLength(confirmationsBefore);
    expect(
      world.orderService.getOrder(world.sessionId, world.orderId).status,
    ).toBe('CONFIRMED');
  });

  it('returns confirmation choice blocks for an awaiting response and a notice after resolution', async () => {
    const world = await createWorld([
      toolCall('add_to_cart', { menuItemId: 'vegetable_samosa', quantity: 1 }),
      toolCall('create_order_draft', {}),
      toolCall('validate_order', { orderId: 'ord_00000000-0000-4000-8000-000000000001' }),
      response('Please confirm.'),
    ]);
    await send(world, 'Order it.');

    const awaiting = await send(world, 'maybe');
    const awaitingMessage = replyEnvelopeSchema.parse(awaiting.json()).data.message;
    expect(awaitingMessage.blocks?.map((block) => block.type)).toEqual([
      'order_summary',
      'suggested_replies',
    ]);

    const declined = await send(world, 'no');
    const declinedMessage = replyEnvelopeSchema.parse(declined.json()).data.message;
    expect(declinedMessage.blocks).toEqual([
      expect.objectContaining({ type: 'notice', tone: 'info' }),
    ]);

    const repeated = await send(world, 'no');
    const repeatedMessage = replyEnvelopeSchema.parse(repeated.json()).data.message;
    expect(repeatedMessage.blocks).toEqual([
      expect.objectContaining({ type: 'notice', tone: 'info' }),
    ]);
  });
});
