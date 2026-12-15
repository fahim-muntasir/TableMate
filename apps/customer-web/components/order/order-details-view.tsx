'use client';

import type { OrderData } from '@tablemate/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatDateTime } from '../../lib/format/datetime';
import { createOrderApi, type OrderApi } from '../../lib/orders/order-api';
import { WebApiError } from '../../lib/web-api-error';
import { StoreHeader } from '../store-header';
import { OrderStatusBadge } from './order-status-badge';
import { OrderSummary } from './order-summary';

type LoadStatus = 'loading' | 'ready' | 'error';

interface LoadError {
  readonly message: string;
  readonly notFound: boolean;
}

const FALLBACK_ERROR =
  'We could not load that order right now. Please try again.';

/**
 * Read-only order snapshot fetched through the same-origin proxy. It has no
 * quantity controls and no confirmation action; yes/no stays in the chat.
 */
export function OrderDetailsView({
  orderId,
  api,
}: {
  readonly orderId: string;
  readonly api?: OrderApi;
}) {
  const client = useMemo(() => api ?? createOrderApi(), [api]);
  const [status, setStatus] = useState<LoadStatus>('loading');
  const [order, setOrder] = useState<OrderData | null>(null);
  const [error, setError] = useState<LoadError | null>(null);
  const mountedRef = useRef(true);

  const load = useCallback(async () => {
    setStatus('loading');
    setError(null);

    try {
      const next = await client.getOrder(orderId);
      if (!mountedRef.current) {
        return;
      }

      setOrder(next);
      setStatus('ready');
    } catch (caught) {
      if (!mountedRef.current) {
        return;
      }

      setError({
        message:
          caught instanceof WebApiError ? caught.customerMessage : FALLBACK_ERROR,
        notFound: caught instanceof WebApiError && caught.status === 404,
      });
      setStatus('error');
    }
  }, [client, orderId]);

  useEffect(() => {
    mountedRef.current = true;
    void load();

    return () => {
      mountedRef.current = false;
    };
  }, [load]);

  return (
    <div className="flex min-h-dvh flex-col">
      <StoreHeader title="Order details" />

      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-4 pb-10">
        {status === 'loading' ? (
          <p role="status" className="py-10 text-center text-sm text-ink-soft">
            Loading order...
          </p>
        ) : null}

        {status === 'error' && error !== null ? (
          <section
            aria-labelledby="order-error-heading"
            className="mt-8 rounded-xl border border-unavailable/40 bg-unavailable/5 px-5 py-8"
          >
            <h2
              id="order-error-heading"
              className="font-serif text-xl font-semibold text-ink"
            >
              {error.notFound ? 'Order not found' : 'Order unavailable'}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">
              {error.message}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {!error.notFound ? (
                <button
                  type="button"
                  onClick={() => void load()}
                  className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
                >
                  Try again
                </button>
              ) : null}
              <a
                href="/chat"
                className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink hover:border-brand hover:text-brand"
              >
                Back to chat
              </a>
              <a
                href="/"
                className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink hover:border-brand hover:text-brand"
              >
                Back to menu
              </a>
            </div>
          </section>
        ) : null}

        {status === 'ready' && order !== null ? (
          <section className="mt-6 rounded-xl border border-line bg-white px-4 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-serif text-xl font-semibold text-ink">
                Order {order.orderId}
              </h2>
              <OrderStatusBadge status={order.status} />
            </div>

            <OrderSummary order={order} />

            <dl className="mt-4 grid gap-2 border-t border-line pt-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Created
                </dt>
                <dd className="mt-0.5 text-ink">
                  {formatDateTime(order.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                  Updated
                </dt>
                <dd className="mt-0.5 text-ink">
                  {formatDateTime(order.updatedAt)}
                </dd>
              </div>
              {order.expiresAt !== null ? (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                    Confirmation expires
                  </dt>
                  <dd className="mt-0.5 text-ink">
                    {formatDateTime(order.expiresAt)}
                  </dd>
                </div>
              ) : null}
              {order.confirmedAt !== null ? (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                    Confirmed
                  </dt>
                  <dd className="mt-0.5 text-ink">
                    {formatDateTime(order.confirmedAt)}
                  </dd>
                </div>
              ) : null}
              {order.cancelledAt !== null ? (
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                    Cancelled
                  </dt>
                  <dd className="mt-0.5 text-ink">
                    {formatDateTime(order.cancelledAt)}
                  </dd>
                </div>
              ) : null}
            </dl>

            <div className="mt-4 flex flex-wrap gap-2">
              {order.status === 'PENDING_CONFIRMATION' ? (
                <a
                  href="/chat"
                  className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-strong"
                >
                  Confirm in chat
                </a>
              ) : null}
              <a
                href="/"
                className="rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-ink hover:border-brand hover:text-brand"
              >
                Back to menu
              </a>
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}
