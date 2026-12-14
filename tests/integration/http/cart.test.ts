import {
  apiErrorEnvelopeSchema,
  cartDataSchema,
  cartResponseDataSchema,
  successEnvelopeSchema,
} from '@tablemate/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { GUEST_COOKIE_TTL_MS } from '../../../src/http/guest-cookie.js';
import { createTestHttpApp, type TestHttpApp } from '../../helpers/http-app.js';
import { tamperCookieSignature } from '../../helpers/tamper-cookie.js';
import {
  createWebGuestHarness,
  type WebGuestHarness,
} from '../../helpers/web-guest-harness.js';

const cartEnvelopeSchema = successEnvelopeSchema(cartResponseDataSchema);
const EMPTY_CART = {
  lines: [],
  itemCount: 0,
  subtotalCents: 0,
  totalCents: 0,
  currency: 'BDT',
} as const;

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

function cookieHeader(harness: WebGuestHarness, guestId?: string): string {
  const id = guestId ?? harness.cookie.createGuestId();
  return harness.cookie.serialize(id).split(';')[0] ?? '';
}

async function createApp(
  harness: WebGuestHarness = createWebGuestHarness(),
): Promise<WebGuestHarness> {
  httpApp = await createTestHttpApp({ harness });
  return harness;
}

function request(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  cookie: string | undefined,
  payload?: unknown,
) {
  return httpApp!.app.inject({
    method,
    url,
    headers: cookie === undefined ? {} : { cookie },
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
}

function readCart(response: { json(): unknown }) {
  return cartEnvelopeSchema.parse(response.json()).data.cart;
}

function errorCode(response: { json(): unknown }): string {
  return apiErrorEnvelopeSchema.parse(response.json()).error.code;
}

function stateCounts(harness: WebGuestHarness) {
  return {
    customers: harness.customerRepository.customers.size,
    sessions: harness.sessionRepository.sessions.size,
  };
}

describe('guest cart authentication', () => {
  it('rejects missing, malformed, tampered, and expired cookies', async () => {
    const harness = await createApp();
    const signed = cookieHeader(harness);
    const tampered = tamperCookieSignature(signed);
    const guestId = harness.cookie.createGuestId();
    const expired = cookieHeader(harness, guestId);
    harness.clock.advance(GUEST_COOKIE_TTL_MS + 60_000);

    const invalidHeaders = [
      {},
      { cookie: 'tm_guest=not-a-token' },
      { cookie: tampered },
      { cookie: expired },
    ];

    for (const headers of invalidHeaders) {
      const response = await httpApp!.app.inject({
        method: 'GET',
        url: '/api/v1/cart',
        headers,
      });

      expect(response.statusCode).toBe(401);
      expect(errorCode(response)).toBe('UNAUTHORIZED');
    }

    expect(stateCounts(harness)).toEqual({ customers: 0, sessions: 0 });
  });

  it('returns an empty cart for a valid cookie with no session and creates nothing', async () => {
    const harness = await createApp();
    const cookie = cookieHeader(harness);

    const response = await request('GET', '/api/v1/cart', cookie);

    expect(response.statusCode).toBe(200);
    expect(readCart(response)).toEqual(EMPTY_CART);
    expect(stateCounts(harness)).toEqual({ customers: 0, sessions: 0 });
  });
});

describe('cart mutations over HTTP', () => {
  it('adds items with authoritative menu prices and totals', async () => {
    const harness = await createApp();
    const cookie = cookieHeader(harness);

    const response = await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'vegetable_samosa',
      quantity: 2,
    });

    expect(response.statusCode).toBe(200);
    expect(readCart(response)).toEqual({
      lines: [
        {
          menuItemId: 'vegetable_samosa',
          name: 'Vegetable Samosa',
          quantity: 2,
          unitPriceCents: 15_000,
          lineTotalCents: 30_000,
          available: true,
        },
      ],
      itemCount: 2,
      subtotalCents: 30_000,
      totalCents: 30_000,
      currency: 'BDT',
    });
    expect(stateCounts(harness)).toEqual({ customers: 1, sessions: 1 });
  });

  it('sets an absolute quantity on PATCH and removes a whole line on DELETE', async () => {
    const harness = await createApp();
    const cookie = cookieHeader(harness);

    await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'vegetable_samosa',
      quantity: 1,
    });
    await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'beguni',
      quantity: 1,
    });

    const patched = await request(
      'PATCH',
      '/api/v1/cart/items/vegetable_samosa',
      cookie,
      { quantity: 3 },
    );
    expect(patched.statusCode).toBe(200);
    expect(readCart(patched)).toMatchObject({
      itemCount: 4,
      subtotalCents: 3 * 15_000 + 18_000,
      totalCents: 3 * 15_000 + 18_000,
    });

    const removed = await request(
      'DELETE',
      '/api/v1/cart/items/beguni',
      cookie,
    );
    expect(removed.statusCode).toBe(200);
    const cart = cartDataSchema.parse(readCart(removed));
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]?.menuItemId).toBe('vegetable_samosa');
    expect(cart.totalCents).toBe(3 * 15_000);

    const missing = await request(
      'DELETE',
      '/api/v1/cart/items/beguni',
      cookie,
    );
    expect(missing.statusCode).toBe(404);
    expect(errorCode(missing)).toBe('CART_ITEM_NOT_FOUND');
  });

  it('rejects malformed and unknown menu item ids without changing the cart', async () => {
    const harness = await createApp();
    const cookie = cookieHeader(harness);

    await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'vegetable_samosa',
      quantity: 1,
    });

    const malformed = await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'Not A Slug',
      quantity: 1,
    });
    expect(malformed.statusCode).toBe(400);
    expect(errorCode(malformed)).toBe('VALIDATION_ERROR');

    const unknown = await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'not_on_menu',
      quantity: 1,
    });
    expect(unknown.statusCode).toBe(404);
    expect(errorCode(unknown)).toBe('MENU_ITEM_NOT_FOUND');

    const patched = await request(
      'PATCH',
      '/api/v1/cart/items/not_on_menu',
      cookie,
      { quantity: 1 },
    );
    expect(patched.statusCode).toBe(404);
    expect(errorCode(patched)).toBe('CART_ITEM_NOT_FOUND');

    const cart = readCart(await request('GET', '/api/v1/cart', cookie));
    expect(cart).toMatchObject({ itemCount: 1, totalCents: 15_000 });
  });

  it('rejects unavailable items and insufficient stock with 409', async () => {
    const harness = await createApp();
    const cookie = cookieHeader(harness);

    const unavailable = await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'mutton_kacchi',
      quantity: 1,
    });
    expect(unavailable.statusCode).toBe(409);
    expect(errorCode(unavailable)).toBe('ITEM_UNAVAILABLE');

    const insufficient = await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'beef_steak',
      quantity: 4,
    });
    expect(insufficient.statusCode).toBe(409);
    expect(errorCode(insufficient)).toBe('INSUFFICIENT_STOCK');

    expect(readCart(await request('GET', '/api/v1/cart', cookie))).toEqual(
      EMPTY_CART,
    );
  });

  it('rejects invalid quantities with 400', async () => {
    const harness = await createApp();
    const cookie = cookieHeader(harness);

    await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'vegetable_samosa',
      quantity: 1,
    });

    for (const quantity of [0, 21, 1.5, -1]) {
      const response = await request('POST', '/api/v1/cart/items', cookie, {
        menuItemId: 'vegetable_samosa',
        quantity,
      });
      expect(response.statusCode).toBe(400);
      expect(errorCode(response)).toBe('VALIDATION_ERROR');
    }

    const cart = readCart(await request('GET', '/api/v1/cart', cookie));
    expect(cart.itemCount).toBe(1);
  });

  it('enforces the per-line and cart limits', async () => {
    const harness = await createApp();
    const cookie = cookieHeader(harness);

    const filled = await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'vegetable_samosa',
      quantity: 20,
    });
    expect(filled.statusCode).toBe(200);

    const overflow = await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'vegetable_samosa',
      quantity: 1,
    });
    expect(overflow.statusCode).toBe(409);
    expect(errorCode(overflow)).toBe('CART_LIMIT_EXCEEDED');
    expect(readCart(await request('GET', '/api/v1/cart', cookie)).itemCount).toBe(
      20,
    );
  });

  it('rejects price and total tampering without changing the cart', async () => {
    const harness = await createApp();
    const cookie = cookieHeader(harness);

    await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'vegetable_samosa',
      quantity: 1,
    });

    const tamperedBodies = [
      { menuItemId: 'beguni', quantity: 1, priceCents: 1 },
      { menuItemId: 'beguni', quantity: 1, totalCents: 1 },
      { menuItemId: 'beguni', quantity: 1, sessionId: 'session_x' },
      { menuItemId: 'beguni', quantity: 1, restaurantId: 'other_restaurant' },
      { menuItemId: 'beguni', quantity: 1, confirmationId: 'conf_x' },
    ];

    for (const payload of tamperedBodies) {
      const response = await request('POST', '/api/v1/cart/items', cookie, payload);
      expect(response.statusCode).toBe(400);
      expect(errorCode(response)).toBe('VALIDATION_ERROR');
    }

    const tamperedPatch = await request(
      'PATCH',
      '/api/v1/cart/items/vegetable_samosa',
      cookie,
      { quantity: 2, unitPriceCents: 1 },
    );
    expect(tamperedPatch.statusCode).toBe(400);

    const cart = readCart(await request('GET', '/api/v1/cart', cookie));
    expect(cart).toMatchObject({
      itemCount: 1,
      subtotalCents: 15_000,
      totalCents: 15_000,
    });
    expect(cart.lines.map((line) => line.menuItemId)).toEqual([
      'vegetable_samosa',
    ]);
  });

  it('isolates carts per guest cookie', async () => {
    const harness = await createApp();
    const first = cookieHeader(harness);
    const second = cookieHeader(harness);

    await request('POST', '/api/v1/cart/items', first, {
      menuItemId: 'vegetable_samosa',
      quantity: 2,
    });
    await request('POST', '/api/v1/cart/items', second, {
      menuItemId: 'beguni',
      quantity: 1,
    });

    const firstCart = readCart(await request('GET', '/api/v1/cart', first));
    const secondCart = readCart(await request('GET', '/api/v1/cart', second));

    expect(firstCart.lines.map((line) => line.menuItemId)).toEqual([
      'vegetable_samosa',
    ]);
    expect(firstCart.totalCents).toBe(30_000);
    expect(secondCart.lines.map((line) => line.menuItemId)).toEqual(['beguni']);
    expect(secondCart.totalCents).toBe(18_000);
    expect(stateCounts(harness)).toEqual({ customers: 2, sessions: 2 });
  });

  it('clears the cart when the guest session is reset', async () => {
    const harness = await createApp();
    const cookie = cookieHeader(harness);

    await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'vegetable_samosa',
      quantity: 2,
    });

    const reset = await request('POST', '/api/v1/session/reset', cookie);
    expect(reset.statusCode).toBe(200);

    expect(readCart(await request('GET', '/api/v1/cart', cookie))).toEqual(
      EMPTY_CART,
    );
  });

  it('rejects client-supplied query selectors before creating state', async () => {
    const harness = await createApp();
    const cookie = cookieHeader(harness);

    const read = await request(
      'GET',
      '/api/v1/cart?sessionId=session_00000000-0000-4000-8000-000000000001',
      cookie,
    );
    expect(read.statusCode).toBe(400);
    expect(errorCode(read)).toBe('VALIDATION_ERROR');

    const write = await request(
      'POST',
      '/api/v1/cart/items?restaurantId=other_restaurant',
      cookie,
      { menuItemId: 'vegetable_samosa', quantity: 1 },
    );
    expect(write.statusCode).toBe(400);

    const remove = await request(
      'DELETE',
      '/api/v1/cart/items/vegetable_samosa?priceCents=1',
      cookie,
    );
    expect(remove.statusCode).toBe(400);

    expect(stateCounts(harness)).toEqual({ customers: 0, sessions: 0 });
  });

  it('rejects unexpected body fields on DELETE', async () => {
    const harness = await createApp();
    const cookie = cookieHeader(harness);

    await request('POST', '/api/v1/cart/items', cookie, {
      menuItemId: 'vegetable_samosa',
      quantity: 1,
    });

    const response = await request(
      'DELETE',
      '/api/v1/cart/items/vegetable_samosa',
      cookie,
      { sessionId: 'session_x' },
    );
    expect(response.statusCode).toBe(400);
    expect(errorCode(response)).toBe('VALIDATION_ERROR');
    expect(readCart(await request('GET', '/api/v1/cart', cookie)).itemCount).toBe(
      1,
    );
  });
});
