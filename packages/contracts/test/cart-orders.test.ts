import { describe, expect, it } from 'vitest';
import {
  addCartItemBodySchema,
  cartDataSchema,
  cartItemParamsSchema,
  cartLineDataSchema,
  cartResponseDataSchema,
  CART_MAX_ITEMS,
  CART_MAX_LINES,
  CART_MAX_QUANTITY,
  ORDER_STATUSES,
  orderDataSchema,
  orderLineDataSchema,
  orderParamsSchema,
  orderResponseDataSchema,
  orderStatusSchema,
  pendingOrderResponseDataSchema,
  updateCartItemBodySchema,
} from '../src/index.js';

const LINE = {
  menuItemId: 'vegetable_samosa',
  name: 'Vegetable Samosa',
  quantity: 2,
  unitPriceCents: 15_000,
  lineTotalCents: 30_000,
  available: true,
} as const;

const CART = {
  lines: [LINE],
  itemCount: 2,
  subtotalCents: 30_000,
  totalCents: 30_000,
  currency: 'BDT',
} as const;

const ORDER_ID = 'ord_00000000-0000-4000-8000-000000000001';

const ORDER_LINE = {
  menuItemId: LINE.menuItemId,
  name: LINE.name,
  quantity: LINE.quantity,
  unitPriceCents: LINE.unitPriceCents,
  lineTotalCents: LINE.lineTotalCents,
} as const;

const ORDER = {
  orderId: ORDER_ID,
  status: 'PENDING_CONFIRMATION',
  lines: [ORDER_LINE],
  itemCount: 2,
  subtotalCents: 30_000,
  totalCents: 30_000,
  currency: 'BDT',
  createdAt: '2026-12-12T00:00:00.000Z',
  updatedAt: '2026-12-12T00:00:00.000Z',
  expiresAt: '2026-12-12T00:10:00.000Z',
  confirmedAt: null,
  cancelledAt: null,
} as const;

describe('cart data contract', () => {
  it('accepts an authoritative cart', () => {
    expect(cartDataSchema.parse(CART)).toEqual(CART);
  });

  it('accepts an empty cart', () => {
    const empty = {
      lines: [],
      itemCount: 0,
      subtotalCents: 0,
      totalCents: 0,
      currency: 'BDT',
    };

    expect(cartDataSchema.parse(empty)).toEqual(empty);
  });

  it('rejects a mismatched line total', () => {
    expect(() =>
      cartLineDataSchema.parse({ ...LINE, lineTotalCents: 1 }),
    ).toThrow();
  });

  it('rejects inconsistent cart totals', () => {
    expect(() => cartDataSchema.parse({ ...CART, itemCount: 3 })).toThrow();
    expect(() =>
      cartDataSchema.parse({ ...CART, subtotalCents: 1, totalCents: 1 }),
    ).toThrow();
    expect(() => cartDataSchema.parse({ ...CART, totalCents: 1 })).toThrow();
  });

  it('rejects quantities outside the backend bounds', () => {
    for (const quantity of [0, CART_MAX_QUANTITY + 1, 1.5]) {
      expect(() =>
        cartLineDataSchema.parse({ ...LINE, quantity, lineTotalCents: 0 }),
      ).toThrow();
    }
  });

  it('rejects client-supplied identity and price fields', () => {
    for (const extra of [
      { sessionId: 'session_x' },
      { customerId: 'customer_1' },
      { restaurantId: 'other_restaurant' },
      { priceCents: 1 },
      { discountCents: 1 },
    ]) {
      expect(() => cartDataSchema.parse({ ...CART, ...extra })).toThrow();
      expect(() => cartLineDataSchema.parse({ ...LINE, ...extra })).toThrow();
    }
  });

  it('rejects more lines than the backend allows', () => {
    const lines = Array.from({ length: CART_MAX_LINES + 1 }, (_, index) => ({
      ...LINE,
      menuItemId: `item_${index}`,
      quantity: 1,
      lineTotalCents: LINE.unitPriceCents,
    }));

    expect(() =>
      cartDataSchema.parse({
        ...CART,
        lines,
        itemCount: lines.length,
        subtotalCents: lines.length * LINE.unitPriceCents,
        totalCents: lines.length * LINE.unitPriceCents,
      }),
    ).toThrow();
  });

  it('accepts a strict cart response envelope data', () => {
    expect(cartResponseDataSchema.parse({ cart: CART })).toEqual({ cart: CART });
  });
});

describe('cart request contracts', () => {
  it('accepts strict add and update bodies', () => {
    expect(
      addCartItemBodySchema.parse({
        menuItemId: 'vegetable_samosa',
        quantity: 1,
      }),
    ).toEqual({ menuItemId: 'vegetable_samosa', quantity: 1 });
    expect(updateCartItemBodySchema.parse({ quantity: 2 })).toEqual({
      quantity: 2,
    });
  });

  it('rejects client-supplied price, total, identity, and confirmation fields', () => {
    const forbidden = [
      { priceCents: 1 },
      { totalCents: 1 },
      { unitPriceCents: 1 },
      { sessionId: 'session_x' },
      { customerId: 'customer_1' },
      { restaurantId: 'other_restaurant' },
      { confirmationId: 'conf_x' },
    ];

    for (const extra of forbidden) {
      expect(() =>
        addCartItemBodySchema.parse({
          menuItemId: 'vegetable_samosa',
          quantity: 1,
          ...extra,
        }),
      ).toThrow();
      expect(() =>
        updateCartItemBodySchema.parse({ quantity: 1, ...extra }),
      ).toThrow();
    }
  });

  it('rejects invalid quantities and menu item ids', () => {
    for (const quantity of [0, CART_MAX_QUANTITY + 1, 1.5, -1]) {
      expect(() =>
        addCartItemBodySchema.parse({
          menuItemId: 'vegetable_samosa',
          quantity,
        }),
      ).toThrow();
      expect(() => updateCartItemBodySchema.parse({ quantity })).toThrow();
    }

    expect(() =>
      addCartItemBodySchema.parse({
        menuItemId: 'Not A Slug',
        quantity: 1,
      }),
    ).toThrow();
  });

  it('validates route params strictly', () => {
    expect(
      cartItemParamsSchema.parse({ menuItemId: 'vegetable_samosa' }),
    ).toEqual({ menuItemId: 'vegetable_samosa' });
    expect(() =>
      cartItemParamsSchema.parse({ menuItemId: 'vegetable_samosa', extra: 1 }),
    ).toThrow();
  });
});

describe('order data contract', () => {
  it('accepts a pending order snapshot', () => {
    expect(orderDataSchema.parse(ORDER)).toEqual(ORDER);
  });

  it('accepts confirmed and cancelled orders with their optional timestamps', () => {
    const confirmed = orderDataSchema.parse({
      ...ORDER,
      status: 'CONFIRMED',
      confirmedAt: '2026-12-12T00:01:00.000Z',
      expiresAt: null,
    });
    expect(confirmed.status).toBe('CONFIRMED');

    const cancelled = orderDataSchema.parse({
      ...ORDER,
      status: 'CANCELLED',
      cancelledAt: '2026-12-12T00:01:00.000Z',
      expiresAt: null,
    });
    expect(cancelled.status).toBe('CANCELLED');
  });

  it('rejects internal ownership, fingerprint, and confirmation fields', () => {
    for (const extra of [
      { sessionId: 'session_x' },
      { cartFingerprint: 'vegetable_samosa:2' },
      { confirmationId: 'conf_x' },
      { customerId: 'customer_1' },
      { restaurantId: 'other_restaurant' },
    ]) {
      expect(() => orderDataSchema.parse({ ...ORDER, ...extra })).toThrow();
    }
  });

  it('rejects missing status timestamps', () => {
    expect(() =>
      orderDataSchema.parse({ ...ORDER, expiresAt: null }),
    ).toThrow();
    expect(() =>
      orderDataSchema.parse({
        ...ORDER,
        status: 'CONFIRMED',
        expiresAt: null,
      }),
    ).toThrow();
    expect(() =>
      orderDataSchema.parse({
        ...ORDER,
        status: 'CANCELLED',
        expiresAt: null,
      }),
    ).toThrow();
  });

  it('rejects malformed order ids and line totals', () => {
    expect(() =>
      orderDataSchema.parse({ ...ORDER, orderId: 'ord_not-a-uuid' }),
    ).toThrow();
    expect(() =>
      orderLineDataSchema.parse({
        ...ORDER_LINE,
        lineTotalCents: 1,
      }),
    ).toThrow();
  });

  it('keeps the shared order status list in sync with the schema', () => {
    for (const status of ORDER_STATUSES) {
      expect(orderStatusSchema.parse(status)).toBe(status);
    }
    expect(() => orderStatusSchema.parse('UNKNOWN')).toThrow();
  });

  it('accepts order and pending-order response data', () => {
    expect(orderResponseDataSchema.parse({ order: ORDER })).toEqual({
      order: ORDER,
    });
    expect(
      pendingOrderResponseDataSchema.parse({ order: ORDER }),
    ).toEqual({ order: ORDER });
    expect(pendingOrderResponseDataSchema.parse({ order: null })).toEqual({
      order: null,
    });
  });

  it('validates order route params strictly', () => {
    expect(orderParamsSchema.parse({ orderId: ORDER_ID })).toEqual({
      orderId: ORDER_ID,
    });
    expect(() =>
      orderParamsSchema.parse({ orderId: ORDER_ID, sessionId: 'session_x' }),
    ).toThrow();
    expect(() => orderParamsSchema.parse({ orderId: 'ord_bad' })).toThrow();
  });

  it('exposes backend-aligned cart limits for drift checks', () => {
    expect(CART_MAX_QUANTITY).toBe(20);
    expect(CART_MAX_LINES).toBe(20);
    expect(CART_MAX_ITEMS).toBe(50);
  });
});
