import {
  apiErrorEnvelopeSchema,
  orderResponseDataSchema,
  pendingOrderResponseDataSchema,
  successEnvelopeSchema,
} from '@tablemate/contracts';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it } from 'vitest';
import { createWaiterRunner } from '../../../src/agent/runner.js';
import { createMenuTools } from '../../../src/agent/tools/index.js';
import type { TurnRunner } from '../../../src/http/message-routes.js';
import { createTestHttpApp, type TestHttpApp } from '../../helpers/http-app.js';
import { tamperCookieSignature } from '../../helpers/tamper-cookie.js';
import {
  createWebGuestHarness,
  type WebGuestHarness,
} from '../../helpers/web-guest-harness.js';

const orderEnvelopeSchema = successEnvelopeSchema(orderResponseDataSchema);
const pendingEnvelopeSchema = successEnvelopeSchema(
  pendingOrderResponseDataSchema,
);

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

function cookieHeader(harness: WebGuestHarness, guestId?: string): string {
  const id = guestId ?? harness.cookie.createGuestId();
  return harness.cookie.serialize(id).split(';')[0] ?? '';
}

function errorCode(response: { json(): unknown }): string {
  return apiErrorEnvelopeSchema.parse(response.json()).error.code;
}

interface OrderWorld {
  readonly harness: WebGuestHarness;
  readonly cookie: string;
  readonly sessionId: string;
  readonly orderId: string;
}

/**
 * Creates a guest session through the HTTP route, then seeds a pending order
 * through the same services the HTTP adapter reads from.
 */
async function createWorld(): Promise<OrderWorld> {
  const harness = createWebGuestHarness();
  httpApp = await createTestHttpApp({ harness });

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
  const draft = harness.orderService.createOrderDraft(sessionId);
  harness.orderService.validateOrder(sessionId, draft.orderId);

  return { harness, cookie, sessionId, orderId: draft.orderId };
}

function get(cookie: string | undefined, url: string) {
  return httpApp!.app.inject({
    method: 'GET',
    url,
    headers: cookie === undefined ? {} : { cookie },
  });
}

function send(cookie: string, message: string) {
  return httpApp!.app.inject({
    method: 'POST',
    url: '/api/v1/messages',
    headers: { cookie },
    payload: { message },
  });
}

/**
 * Builds the real waiter runner over the harness approval workflow. The model
 * must never be called for a yes/no turn; reaching it would be a regression.
 */
function createConfirmationRunner(harness: WebGuestHarness): {
  readonly model: MockLanguageModelV4;
  readonly runner: TurnRunner;
} {
  const model = new MockLanguageModelV4({
    doGenerate: async () => {
      throw new Error('the model must not be called for a confirmation turn');
    },
  });
  const runner = createWaiterRunner({
    tools: createMenuTools({ menuService: harness.menuService }),
    model,
    sessionStore: harness.sessionStore,
    approvalWorkflow: harness.approvalWorkflow,
  });

  return { model, runner };
}

describe('guest order read authentication', () => {
  it('rejects missing and tampered cookies on both read routes', async () => {
    const world = await createWorld();
    const tampered = tamperCookieSignature(world.cookie);

    for (const url of ['/api/v1/orders/pending', `/api/v1/orders/${world.orderId}`]) {
      for (const headers of [{}, { cookie: tampered }]) {
        const response = await httpApp!.app.inject({
          method: 'GET',
          url,
          headers,
        });

        expect(response.statusCode).toBe(401);
        expect(errorCode(response)).toBe('UNAUTHORIZED');
      }
    }
  });

  it('returns a null pending order for a valid cookie with no session', async () => {
    const harness = createWebGuestHarness();
    httpApp = await createTestHttpApp({ harness });
    const cookie = cookieHeader(harness);

    const response = await get(cookie, '/api/v1/orders/pending');

    expect(response.statusCode).toBe(200);
    expect(pendingEnvelopeSchema.parse(response.json()).data).toEqual({
      order: null,
    });
    expect(harness.customerRepository.customers.size).toBe(0);
    expect(harness.sessionRepository.sessions.size).toBe(0);
  });

  it('rejects client-supplied query selectors', async () => {
    const world = await createWorld();

    const pending = await get(
      world.cookie,
      '/api/v1/orders/pending?sessionId=session_00000000-0000-4000-8000-000000000001',
    );
    expect(pending.statusCode).toBe(400);
    expect(errorCode(pending)).toBe('VALIDATION_ERROR');

    const byId = await get(
      world.cookie,
      `/api/v1/orders/${world.orderId}?restaurantId=other_restaurant`,
    );
    expect(byId.statusCode).toBe(400);
  });
});

describe('GET /api/v1/orders/pending', () => {
  it('returns the authoritative pending snapshot without internal identifiers', async () => {
    const world = await createWorld();

    const response = await get(world.cookie, '/api/v1/orders/pending');

    expect(response.statusCode).toBe(200);
    const order = pendingEnvelopeSchema.parse(response.json()).data.order;
    expect(order).toMatchObject({
      orderId: world.orderId,
      status: 'PENDING_CONFIRMATION',
      itemCount: 2,
      subtotalCents: 30_000,
      totalCents: 30_000,
      currency: 'BDT',
      confirmedAt: null,
      cancelledAt: null,
    });
    expect(order?.expiresAt).not.toBeNull();
    expect(order?.lines).toEqual([
      {
        menuItemId: 'vegetable_samosa',
        name: 'Vegetable Samosa',
        quantity: 2,
        unitPriceCents: 15_000,
        lineTotalCents: 30_000,
      },
    ]);

    const body = response.body;
    expect(body).not.toContain(world.sessionId);
    expect(body).not.toContain('cartFingerprint');
    expect(body).not.toContain('conf_');
    expect(body).not.toContain('session_');
  });

  it('returns null when a session has no pending order', async () => {
    const harness = createWebGuestHarness();
    httpApp = await createTestHttpApp({ harness });
    const cookie = cookieHeader(harness);

    await httpApp.app.inject({
      method: 'POST',
      url: '/api/v1/cart/items',
      headers: { cookie },
      payload: { menuItemId: 'vegetable_samosa', quantity: 1 },
    });

    const response = await get(cookie, '/api/v1/orders/pending');
    expect(response.statusCode).toBe(200);
    expect(pendingEnvelopeSchema.parse(response.json()).data).toEqual({
      order: null,
    });
  });
});

describe('GET /api/v1/orders/:orderId', () => {
  it('returns an owned order snapshot', async () => {
    const world = await createWorld();

    const response = await get(world.cookie, `/api/v1/orders/${world.orderId}`);

    expect(response.statusCode).toBe(200);
    const order = orderEnvelopeSchema.parse(response.json()).data.order;
    expect(order.orderId).toBe(world.orderId);
    expect(order.status).toBe('PENDING_CONFIRMATION');
    expect(order.totalCents).toBe(30_000);
  });

  it('treats foreign, unknown, and sessionless reads as not found', async () => {
    const world = await createWorld();
    const foreignCookie = cookieHeader(world.harness);
    const created = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie: foreignCookie },
    });
    expect(created.statusCode).toBe(200);

    const foreign = await get(
      foreignCookie,
      `/api/v1/orders/${world.orderId}`,
    );
    expect(foreign.statusCode).toBe(404);
    expect(errorCode(foreign)).toBe('ORDER_NOT_FOUND');

    const unknown = await get(
      world.cookie,
      '/api/v1/orders/ord_00000000-0000-4000-8000-000000000099',
    );
    expect(unknown.statusCode).toBe(404);
    expect(errorCode(unknown)).toBe('ORDER_NOT_FOUND');

    const sessionlessCookie = cookieHeader(world.harness);
    const sessionless = await get(
      sessionlessCookie,
      `/api/v1/orders/${world.orderId}`,
    );
    expect(sessionless.statusCode).toBe(404);
    expect(errorCode(sessionless)).toBe('ORDER_NOT_FOUND');

    const malformed = await get(world.cookie, '/api/v1/orders/ord_not-a-uuid');
    expect(malformed.statusCode).toBe(400);
    expect(errorCode(malformed)).toBe('VALIDATION_ERROR');
  });
});

describe('order confirmation stays on the conversation route', () => {
  it('has no dedicated confirmation endpoint', async () => {
    const world = await createWorld();

    const response = await httpApp!.app.inject({
      method: 'POST',
      url: `/api/v1/orders/${world.orderId}/confirm`,
      headers: { cookie: world.cookie },
      payload: { confirmationId: 'conf_x' },
    });

    expect(response.statusCode).toBe(404);
    expect(
      world.harness.orderService.getOrder(world.sessionId, world.orderId).status,
    ).toBe('PENDING_CONFIRMATION');
  });

  it('confirms a pending order through POST /messages without calling the model', async () => {
    const world = await createWorld();
    const { model, runner } = createConfirmationRunner(world.harness);
    await httpApp!.close();
    httpApp = await createTestHttpApp({ harness: world.harness, runner });

    const confirmed = await send(world.cookie, 'yes');
    expect(confirmed.statusCode).toBe(200);

    const order = world.harness.orderService.getOrder(
      world.sessionId,
      world.orderId,
    );
    expect(order.status).toBe('CONFIRMED');
    expect(order.confirmedAt).toBeDefined();
    expect(model.doGenerateCalls).toHaveLength(0);

    const pending = await get(world.cookie, '/api/v1/orders/pending');
    expect(pendingEnvelopeSchema.parse(pending.json()).data).toEqual({
      order: null,
    });

    const read = await get(world.cookie, `/api/v1/orders/${world.orderId}`);
    const confirmedOrder = orderEnvelopeSchema.parse(read.json()).data.order;
    expect(confirmedOrder.status).toBe('CONFIRMED');
    expect(confirmedOrder.confirmedAt).not.toBeNull();
    expect(confirmedOrder.expiresAt).toBe(order.expiresAt);
    expect(world.harness.cartService.getCart(world.sessionId).lines).toEqual([]);
  });

  it('rejects a stale confirmation without clearing the changed cart', async () => {
    const world = await createWorld();
    const { runner } = createConfirmationRunner(world.harness);
    await httpApp!.close();
    httpApp = await createTestHttpApp({ harness: world.harness, runner });

    const changed = await httpApp.app.inject({
      method: 'POST',
      url: '/api/v1/cart/items',
      headers: { cookie: world.cookie },
      payload: { menuItemId: 'beguni', quantity: 1 },
    });
    expect(changed.statusCode).toBe(200);

    const response = await send(world.cookie, 'yes');

    expect(response.statusCode).toBe(500);
    expect(errorCode(response)).toBe('INTERNAL_ERROR');

    const order = world.harness.orderService.getOrder(
      world.sessionId,
      world.orderId,
    );
    expect(order.status).toBe('CANCELLED');
    expect(order.cancelledAt).toBeDefined();

    const cart = world.harness.cartService.getCart(world.sessionId);
    expect(cart.lines.map((line) => line.menuItemId).sort()).toEqual([
      'beguni',
      'vegetable_samosa',
    ]);
    expect(cart.totalCents).toBe(2 * 15_000 + 18_000);

    const pending = await get(world.cookie, '/api/v1/orders/pending');
    expect(pendingEnvelopeSchema.parse(pending.json()).data).toEqual({
      order: null,
    });
  });
});
