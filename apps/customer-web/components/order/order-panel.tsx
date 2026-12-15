'use client';

import type { OrderData } from '@tablemate/contracts';
import { formatDateTime } from '../../lib/format/datetime';
import { OrderStatusBadge } from './order-status-badge';
import { OrderSummary } from './order-summary';

export function OrderPanel({
  pending,
  order,
  error,
  isRefreshing,
  disabled,
  onRefresh,
  onUseDecision,
}: {
  readonly pending: OrderData | null;
  readonly order: OrderData | null;
  readonly error: string | null;
  readonly isRefreshing: boolean;
  readonly disabled: boolean;
  readonly onRefresh: () => void;
  readonly onUseDecision: (value: 'yes' | 'no') => void;
}) {
  if (pending === null && order === null && error === null) {
    return null;
  }

  const current = pending ?? order;

  return (
    <section
      aria-label="Order status"
      className="mt-4 rounded-xl border border-line bg-parchment/60 px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-serif text-base font-semibold text-ink">
          {pending !== null ? 'Order awaiting confirmation' : 'Order status'}
        </h2>
        {current !== null ? (
          <OrderStatusBadge status={current.status} />
        ) : null}
      </div>

      {error !== null ? (
        <p role="status" className="mt-2 text-sm text-unavailable">
          {error}
        </p>
      ) : null}

      {pending !== null ? (
        <>
          <OrderSummary order={pending} />
          {pending.expiresAt !== null ? (
            <p className="mt-2 text-xs text-ink-soft">
              Confirm before {formatDateTime(pending.expiresAt)}.
            </p>
          ) : null}
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            Reply <span className="font-semibold text-ink">yes</span> to confirm
            or <span className="font-semibold text-ink">no</span> to cancel in
            the chat. Changing the cart before confirming can invalidate this
            review.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onUseDecision('yes')}
              disabled={disabled}
              className="rounded-md border border-brand/40 bg-white px-3 py-1.5 text-xs font-semibold text-brand hover:bg-brand/5 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Fill yes
            </button>
            <button
              type="button"
              onClick={() => onUseDecision('no')}
              disabled={disabled}
              className="rounded-md border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand hover:text-brand disabled:cursor-not-allowed disabled:opacity-50"
            >
              Fill no
            </button>
          </div>
        </>
      ) : order !== null ? (
        <>
          <OrderSummary order={order} />
          {order.status === 'CONFIRMED' && order.confirmedAt !== null ? (
            <p className="mt-2 text-sm font-medium text-available">
              Confirmed {formatDateTime(order.confirmedAt)}.
            </p>
          ) : null}
          {order.status === 'CANCELLED' && order.cancelledAt !== null ? (
            <p className="mt-2 text-sm font-medium text-unavailable">
              Cancelled {formatDateTime(order.cancelledAt)}.
            </p>
          ) : null}
          <a
            href={`/orders/${order.orderId}`}
            className="mt-2 inline-block text-sm font-semibold text-brand underline decoration-brand/30 underline-offset-2 hover:decoration-brand"
          >
            View order details
          </a>
        </>
      ) : null}

      <button
        type="button"
        onClick={onRefresh}
        disabled={isRefreshing || disabled}
        className="mt-3 rounded-md border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand hover:text-brand disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isRefreshing ? 'Refreshing...' : 'Refresh order status'}
      </button>
    </section>
  );
}
