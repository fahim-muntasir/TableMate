import { describe, expect, it, vi } from 'vitest';
import { createOrderApi } from '../lib/orders/order-api';
import { WebApiError } from '../lib/web-api-error';
import { jsonResponse, okError, textResponse } from './chat-fixtures';
import {
  confirmedOrderFixture,
  createStoreFetch,
  okOrder,
  okPending,
  orderIdFixture,
  pendingOrderFixture,
} from './store-fixtures';

function apiWith(fetchImpl: typeof fetch) {
  return createOrderApi({ fetchImpl });
}

function orderReads(calls: readonly { readonly url: string }[]): string[] {
  return calls
    .map((call) => call.url)
    .filter((url) => url.startsWith('/api/v1/orders/'));
}

describe('order api', () => {
  it('reads the pending order projection', async () => {
    const { fetchImpl, calls } = createStoreFetch({
      pending: () => okPending(pendingOrderFixture),
    });
    const api = apiWith(fetchImpl);

    await expect(api.getPendingOrder()).resolves.toEqual(pendingOrderFixture);

    const [call] = calls;
    expect(call?.url).toBe('/api/v1/orders/pending');
    expect(call?.init?.method).toBe('GET');
    expect(call?.init?.body).toBeUndefined();
    expect(call?.init?.credentials).toBe('same-origin');
    expect(call?.init?.cache).toBe('no-store');
  });

  it('returns null when no order is pending', async () => {
    const { fetchImpl } = createStoreFetch({ pending: () => okPending(null) });

    await expect(apiWith(fetchImpl).getPendingOrder()).resolves.toBeNull();
  });

  it('reads an order by its public ID without confirmation fields', async () => {
    const { fetchImpl, calls } = createStoreFetch({
      order: (orderId) => okOrder({ ...confirmedOrderFixture, orderId }),
    });
    const api = apiWith(fetchImpl);

    await expect(api.getOrder(orderIdFixture)).resolves.toMatchObject({
      orderId: orderIdFixture,
      status: 'CONFIRMED',
    });

    expect(orderReads(calls)).toEqual([`/api/v1/orders/${orderIdFixture}`]);
    const [call] = calls;
    expect(call?.init?.method).toBe('GET');
    expect(call?.init?.body).toBeUndefined();
    expect(String(call?.init?.body ?? '')).not.toContain('conf');
  });

  it('rejects an invalid order ID before calling the API', async () => {
    const { fetchImpl, calls } = createStoreFetch();

    await expect(
      apiWith(fetchImpl).getOrder('not-an-order'),
    ).rejects.toMatchObject({
      customerMessage: 'That order link is not valid.',
      retryable: false,
    });
    expect(calls).toHaveLength(0);
  });

  it('maps a missing order to the API safe not-found message', async () => {
    const { fetchImpl } = createStoreFetch({
      order: () =>
        okError(
          'That order could not be found for this session.',
          false,
          404,
          'ORDER_NOT_FOUND',
        ),
    });

    try {
      await apiWith(fetchImpl).getOrder(orderIdFixture);
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebApiError);
      expect((error as WebApiError).customerMessage).toBe(
        'That order could not be found for this session.',
      );
      expect((error as WebApiError).status).toBe(404);
      expect((error as WebApiError).retryable).toBe(false);
    }
  });

  it('maps a 401 to the fixed recovery message', async () => {
    const { fetchImpl } = createStoreFetch({
      pending: () =>
        okError(
          'A valid guest session is required.',
          false,
          401,
          'UNAUTHORIZED',
        ),
    });

    await expect(apiWith(fetchImpl).getPendingOrder()).rejects.toMatchObject({
      customerMessage:
        'Your guest session has expired. Please reload the page to continue.',
      retryable: false,
      status: 401,
    });
  });

  it('rejects a response that violates the shared contract', async () => {
    const { fetchImpl } = createStoreFetch({
      order: () =>
        jsonResponse({ ok: true, data: { order: { status: 'CONFIRMED' } } }),
    });

    await expect(
      apiWith(fetchImpl).getOrder(orderIdFixture),
    ).rejects.toMatchObject({
      customerMessage:
        'We could not load that order right now. Please try again.',
      retryable: true,
    });
  });

  it('maps a non-JSON server failure to a safe message', async () => {
    const { fetchImpl } = createStoreFetch({
      pending: () => textResponse('database exploded', 500),
    });

    try {
      await apiWith(fetchImpl).getPendingOrder();
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebApiError);
      expect((error as WebApiError).customerMessage).toBe(
        'We could not check your pending order right now. Please try again.',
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
      await apiWith(fetchImpl).getPendingOrder();
      expect.unreachable('expected an API error');
    } catch (error) {
      expect(error).toBeInstanceOf(WebApiError);
      expect((error as WebApiError).customerMessage).toBe(
        'We could not check your pending order right now. Please try again.',
      );
      expect((error as WebApiError).retryable).toBe(true);
      expect(String(error)).not.toContain('ECONNREFUSED');
    }
  });
});
