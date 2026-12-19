import type { CartData, OrderData } from '@tablemate/contracts';
import { vi } from 'vitest';
import { jsonResponse, okError } from './chat-fixtures';

export const orderIdFixture = 'ord_11111111-1111-4111-8111-111111111111';

export const emptyCartFixture: CartData = {
  lines: [],
  itemCount: 0,
  subtotalCents: 0,
  totalCents: 0,
  currency: 'BDT',
};

export const cartFixture: CartData = {
  lines: [
    {
      menuItemId: 'chicken_biryani',
      name: 'Chicken Biryani',
      quantity: 1,
      unitPriceCents: 45_000,
      lineTotalCents: 45_000,
      available: true,
    },
    {
      menuItemId: 'borhani',
      name: 'Borhani',
      quantity: 2,
      unitPriceCents: 8_000,
      lineTotalCents: 16_000,
      available: true,
    },
  ],
  itemCount: 3,
  subtotalCents: 61_000,
  totalCents: 61_000,
  currency: 'BDT',
};

export const pendingOrderFixture: OrderData = {
  orderId: orderIdFixture,
  status: 'PENDING_CONFIRMATION',
  lines: [
    {
      menuItemId: 'chicken_biryani',
      name: 'Chicken Biryani',
      quantity: 1,
      unitPriceCents: 45_000,
      lineTotalCents: 45_000,
    },
    {
      menuItemId: 'borhani',
      name: 'Borhani',
      quantity: 2,
      unitPriceCents: 8_000,
      lineTotalCents: 16_000,
    },
  ],
  itemCount: 3,
  subtotalCents: 61_000,
  totalCents: 61_000,
  currency: 'BDT',
  createdAt: '2026-12-14T06:00:00.000Z',
  updatedAt: '2026-12-14T06:00:00.000Z',
  expiresAt: '2026-12-14T06:10:00.000Z',
  confirmedAt: null,
  cancelledAt: null,
};

export const confirmedOrderFixture: OrderData = {
  ...pendingOrderFixture,
  status: 'CONFIRMED',
  updatedAt: '2026-12-14T06:05:00.000Z',
  confirmedAt: '2026-12-14T06:05:00.000Z',
};

export const cancelledOrderFixture: OrderData = {
  ...pendingOrderFixture,
  status: 'CANCELLED',
  updatedAt: '2026-12-14T06:05:00.000Z',
  cancelledAt: '2026-12-14T06:05:00.000Z',
};

export const draftOrderFixture: OrderData = {
  ...pendingOrderFixture,
  status: 'DRAFT',
  expiresAt: null,
};

export function okCart(cart: CartData = cartFixture): Response {
  return jsonResponse({ ok: true, data: { cart } });
}

export function okPending(order: OrderData | null): Response {
  return jsonResponse({ ok: true, data: { order } });
}

export function okOrder(order: OrderData): Response {
  return jsonResponse({ ok: true, data: { order } });
}

export interface StoreCall {
  readonly url: string;
  readonly init: RequestInit | undefined;
}

export interface StoreFetchHandlers {
  readonly cart?: () => Response | Promise<Response>;
  readonly add?: (body: {
    menuItemId: string;
    quantity: number;
  }) => Response | Promise<Response>;
  readonly update?: (
    menuItemId: string,
    body: { quantity: number },
  ) => Response | Promise<Response>;
  readonly remove?: (menuItemId: string) => Response | Promise<Response>;
  readonly pending?: () => Response | Promise<Response>;
  readonly order?: (orderId: string) => Response | Promise<Response>;
}

/**
 * Routes the browser cart/order adapter URLs and records every request so tests
 * can prove the exact method, path, and body the UI sends.
 */
export function createStoreFetch(handlers: StoreFetchHandlers = {}): {
  readonly fetchImpl: typeof fetch;
  readonly calls: StoreCall[];
} {
  const calls: StoreCall[] = [];

  const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    calls.push({ url, init });

    const method = init?.method ?? 'GET';

    if (url === '/api/v1/cart' && method === 'GET') {
      return (handlers.cart ?? (() => okCart()))();
    }

    if (url === '/api/v1/cart/items' && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        menuItemId: string;
        quantity: number;
      };
      return (handlers.add ?? (() => okCart()))(body);
    }

    if (url === '/api/v1/orders/pending' && method === 'GET') {
      return (handlers.pending ?? (() => okPending(null)))();
    }

    const cartItemMatch = /^\/api\/v1\/cart\/items\/([^/]+)$/.exec(url);
    if (cartItemMatch !== null) {
      const menuItemId = decodeURIComponent(cartItemMatch[1] ?? '');

      if (method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          quantity: number;
        };
        return (handlers.update ?? (() => okCart()))(menuItemId, body);
      }

      if (method === 'DELETE') {
        return (handlers.remove ?? (() => okCart()))(menuItemId);
      }
    }

    const orderMatch = /^\/api\/v1\/orders\/(ord_[0-9a-f-]+)$/.exec(url);
    if (orderMatch !== null && method === 'GET') {
      const orderId = orderMatch[1] ?? '';
      return (
        handlers.order ??
        (() =>
          okError(
            'That order could not be found for this session.',
            false,
            404,
            'ORDER_NOT_FOUND',
          ))
      )(orderId);
    }

    return okError('The requested resource was not found.', false, 404, 'NOT_FOUND');
  });

  return { fetchImpl, calls };
}
