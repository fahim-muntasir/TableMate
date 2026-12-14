import {
  messageReplyDataSchema,
  successEnvelopeSchema,
} from '@tablemate/contracts';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it } from 'vitest';
import { createWaiterRunner } from '../../../src/agent/runner.js';
import { createMenuTools } from '../../../src/agent/tools/index.js';
import type { TurnRunner } from '../../../src/http/message-routes.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createOrderApprovalService } from '../../../src/services/order-approval.service.js';
import { createOrderApprovalWorkflow } from '../../../src/services/order-approval-workflow.js';
import { createOrderService } from '../../../src/services/order.service.js';
import { createTestHttpApp, type TestHttpApp } from '../../helpers/http-app.js';
import {
  createWebGuestHarness,
  type WebGuestHarness,
} from '../../helpers/web-guest-harness.js';

const replyEnvelopeSchema = successEnvelopeSchema(messageReplyDataSchema);

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

function cookieHeader(harness: WebGuestHarness): string {
  return harness.cookie.serialize(harness.cookie.createGuestId()).split(';')[0] ?? '';
}

interface ConfirmationWorld {
  readonly harness: WebGuestHarness;
  readonly cookie: string;
  readonly sessionId: string;
  readonly orderId: string;
  readonly model: MockLanguageModelV4;
  readonly runner: TurnRunner;
  readonly orderService: ReturnType<typeof createOrderService>;
}

/**
 * Seeds a pending order through the real services, then wires the real waiter
 * runner. The model is deliberately set to fail if it is ever called, proving
 * that a direct `yes` resolves through the application approval workflow.
 */
async function createConfirmationWorld(): Promise<ConfirmationWorld> {
  const harness = createWebGuestHarness();
  const menuService = createMenuService();
  const approvalService = createOrderApprovalService();
  const orderService = createOrderService({
    cartService: harness.cartService,
    menuService,
    approvalService,
  });
  const approvalWorkflow = createOrderApprovalWorkflow({
    orderService,
    approvalService,
  });
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      throw new Error('the model must not be called for a confirmation turn');
    },
  });
  const runner = createWaiterRunner({
    tools: createMenuTools({ menuService }),
    model,
    sessionStore: harness.sessionStore,
    approvalWorkflow,
  });

  httpApp = await createTestHttpApp({
    webGuestSessions: harness.service,
    guestCookie: harness.cookie,
    runner,
    conversationHistory: harness.conversationHistory,
  });

  const cookie = cookieHeader(harness);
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

  harness.cartService.addItem(sessionId, 'vegetable_samosa', 2);
  const draft = orderService.createOrderDraft(sessionId);
  orderService.validateOrder(sessionId, draft.orderId);

  return { harness, cookie, sessionId, orderId: draft.orderId, model, runner, orderService };
}

function send(cookie: string, message: string) {
  return httpApp!.app.inject({
    method: 'POST',
    url: '/api/v1/messages',
    headers: { cookie },
    payload: { message },
  });
}

describe('order confirmation over the HTTP conversation route', () => {
  it('confirms a pending order through the existing runner workflow', async () => {
    const world = await createConfirmationWorld();

    const response = await send(world.cookie, 'yes');

    expect(response.statusCode).toBe(200);
    const body = replyEnvelopeSchema.parse(response.json()).data.message;
    expect(body.role).toBe('assistant');
    expect(body.text).toContain('Your order is confirmed.');
    expect(
      world.orderService.getOrder(world.sessionId, world.orderId).status,
    ).toBe('CONFIRMED');
    expect(world.harness.cartService.getCart(world.sessionId).lines).toEqual([]);
    expect(world.model.doGenerateCalls).toHaveLength(0);
  });

  it('rejects a repeated confirmation without creating another order', async () => {
    const world = await createConfirmationWorld();

    const first = await send(world.cookie, 'yes');
    const second = await send(world.cookie, 'yes');

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(replyEnvelopeSchema.parse(second.json()).data.message.text).toContain(
      'already been resolved',
    );
    expect(
      world.orderService.getOrder(world.sessionId, world.orderId).status,
    ).toBe('CONFIRMED');
    expect(world.model.doGenerateCalls).toHaveLength(0);
  });

  it('does not expose a separate confirmation endpoint', async () => {
    const world = await createConfirmationWorld();

    const response = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/confirm',
      headers: { cookie: world.cookie },
      payload: { orderId: world.orderId, confirmationId: 'conf_x' },
    });

    expect(response.statusCode).toBe(404);
    expect(
      world.orderService.getOrder(world.sessionId, world.orderId).status,
    ).toBe('PENDING_CONFIRMATION');
  });
});
