import { describe, expect, it, vi } from 'vitest';
import { createCartApi } from '../lib/cart/cart-api';
import { WebApiError } from '../lib/web-api-error';
import { jsonResponse, okError, textResponse } from './chat-fixtures';
import {
  cartFixture,
  createStoreFetch,
  emptyCartFixture,
  okCart,
} from './store-fixtures';

function apiWith(fetchImpl: typeof fetch) {
  return createCartApi({ fetchImpl });
}

describe('cart api', () => {
  it('loads the authoritative cart from the success envelope', async () => {
    const { fetchImpl, calls } = createStoreFetch({
      cart: () => okCart(cartFixture),
    });
    const api = apiWith(fetchImpl);

    await expect(api.getCart()).resolves.toEqual(cartFixture);

    const [call] = calls;
    expect(call?.url).toBe('/api/v1/cart');
    expect(call?.init?.method).toBe('GET');
    expect(call?.init?.body).toBeUndefined();
    expect(call?.init?.headers).toEqual({ accept: 'application/json' });
    expect(call?.init?.credentials).toBe('same-origin');
    expect(call?.init?.cache).toBe('no-store');
  });

  it('returns the empty cart the backend reports', async () => {
    const { fetchImpl } = createStoreFetch({
      cart: () => okCart(emptyCartFixture),
    });

    await expect(apiWith(fetchImpl).getCart()).resolves.toEqual(
      emptyCartFixture,
    );
  });

  it('adds an item with only menu item ID and quantity', async () => {
    const { fetchImpl, calls } = createStoreFetch({
      add: () => okCart(cartFixture),
    });
    const api = apiWith(fetchImpl);

    await expect(api.addItem('borhani', 1)).resolves.toEqual(cartFixture);

    const [call] = calls;
    expect(call?.url).toBe('/api/v1/cart/items');
    expect(call?.init?.method).toBe('POST');
    expect(call?.init?.body).toBe(
      JSON.stringify({ menuItemId: 'borhani', quantity: 1 }),
    );
    expect(call?.init?.headers).toEqual({
      accept: 'application/json',
      'content-type': 'application/json',
    });
    expect(call?.init?.credentials).toBe('same-origin');
  });

  it('rejects an invalid add request before calling the API', async () => {
    const { fetchImpl, calls } = createStoreFetch();

    await expect(
      apiWith(fetchImpl).addItem('Not A Slug', 1),
    ).rejects.toMatchObject({
      customerMessage: 'That cart item is not valid.',
      retryable: false,
    });
    await expect(
      apiWith(fetchImpl).addItem('borhani', 0),
    ).rejects.toMatchObject({
      customerMessage: 'Quantity must be a whole number between 1 and 20.',
      retryable: false,
    });
    expect(calls).toHaveLength(0);
  });

  it('maps an add business failure to the safe backend message', async () => {
    const { fetchImpl } = createStoreFetch({
      add: () =>
        okError(
          'That item is not available right now.',
          false,
          409,
          'ITEM_UNAVAILABLE',
        ),
    });

    await expect(apiWith(fetchImpl).addItem('borhani', 1)).rejects.toMatchObject({
      customerMessage: 'That item is not available right now.',
      retryable: false,
      status: 409,
    });
  });

  it('updates an absolute quantity with only the quantity field', async () => {
    const { fetchImpl, calls } = createStoreFetch({
      update: () => okCart(cartFixture),
    });
    const api = apiWith(fetchImpl);

    await expect(api.updateQuantity('borhani', 3)).resolves.toEqual(cartFixture);

    const [call] = calls;
    expect(call?.url).toBe('/api/v1/cart/items/borhani');
    expect(call?.init?.method).toBe('PATCH');
    expect(call?.init?.body).toBe(JSON.stringify({ quantity: 3 }));
    expect(call?.init?.headers).toEqual({
      accept: 'application/json',
      'content-type': 'application/json',
    });
    expect(call?.init?.credentials).toBe('same-origin');
  });

  it('removes a line without a request body', async () => {
    const next: typeof cartFixture = {
      ...cartFixture,
      lines: cartFixture.lines.filter(
        (line) => line.menuItemId !== 'borhani',
      ),
      itemCount: 1,
      subtotalCents: 45_000,
      totalCents: 45_000,
    };
    const { fetchImpl, calls } = createStoreFetch({
      remove: () => okCart(next),
    });
    const api = apiWith(fetchImpl);

    await expect(api.removeItem('borhani')).resolves.toEqual(next);

    const [call] = calls;
    expect(call?.url).toBe('/api/v1/cart/items/borhani');
    expect(call?.init?.method).toBe('DELETE');
    expect(call?.init?.body).toBeUndefined();
    expect(call?.init?.headers).toEqual({ accept: 'application/json' });
  });

  it.each([0, 21, 1.5, Number.NaN])(
    'rejects invalid quantity %s before calling the API',
    async (quantity) => {
      const { fetchImpl, calls } = createStoreFetch();
      const api = apiWith(fetchImpl);

      await expect(
        api.updateQuantity('borhani', quantity),
      ).rejects.toMatchObject({
        customerMessage:
          'Quantity must be a whole number between 1 and 20.',
        retryable: false,
      });
      expect(calls).toHaveLength(0);
    },
  );

  it('rejects an invalid menu item ID before calling the API', async () => {
    const { fetchImpl, calls } = createStoreFetch();

    await expect(
      apiWith(fetchImpl).removeItem('Not A Slug'),
    ).rejects.toMatchObject({
      customerMessage: 'That cart item is not valid.',
      retryable: false,
    });
    expect(calls).toHaveLength(0);
  });

  it('maps a 401 to the fixed recovery message and keeps the status', async () => {
    const { fetchImpl } = createStoreFetch({
      cart: () =>
        okError(
          'A valid guest session is required.',
          false,
          401,
          'UNAUTHORIZED',
        ),
    });

    try {
      await apiWith(fetchImpl).getCart();
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebApiError);
      expect((error as WebApiError).customerMessage).toBe(
        'Your guest session has expired. Please reload the page to continue.',
      );
      expect((error as WebApiError).retryable).toBe(false);
      expect((error as WebApiError).status).toBe(401);
    }
  });

  it('preserves the API safe message for a business failure', async () => {
    const { fetchImpl } = createStoreFetch({
      update: () =>
        okError(
          'That item is not available right now.',
          false,
          409,
          'ITEM_UNAVAILABLE',
        ),
    });

    await expect(
      apiWith(fetchImpl).updateQuantity('borhani', 3),
    ).rejects.toMatchObject({
      customerMessage: 'That item is not available right now.',
      retryable: false,
      status: 409,
    });
  });

  it('rejects a response that violates the shared contract', async () => {
    const { fetchImpl } = createStoreFetch({
      cart: () =>
        jsonResponse({ ok: true, data: { cart: { lines: 'not-an-array' } } }),
    });

    await expect(apiWith(fetchImpl).getCart()).rejects.toMatchObject({
      customerMessage:
        'We could not load your cart right now. Please try again.',
      retryable: true,
    });
  });

  it('maps a non-JSON server failure to a safe retryable message', async () => {
    const { fetchImpl } = createStoreFetch({
      cart: () => textResponse('database exploded', 500),
    });

    try {
      await apiWith(fetchImpl).getCart();
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebApiError);
      expect((error as WebApiError).customerMessage).toBe(
        'We could not load your cart right now. Please try again.',
      );
      expect((error as WebApiError).retryable).toBe(true);
      expect(String(error)).not.toContain('database exploded');
    }
  });

  it('maps a network failure without leaking details', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new Error('ECONNREFUSED 127.0.0.1:3001');
    });

    try {
      await apiWith(fetchImpl).getCart();
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebApiError);
      expect((error as WebApiError).customerMessage).toBe(
        'We could not load your cart right now. Please try again.',
      );
      expect((error as WebApiError).retryable).toBe(true);
      expect(String(error)).not.toContain('ECONNREFUSED');
    }
  });
});
