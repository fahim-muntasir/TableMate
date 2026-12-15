import type { OrderData } from '@tablemate/contracts';
import { formatDateTime } from '../../lib/format/datetime';
import { formatMoney } from '../../lib/format/money';
import { OrderStatusBadge } from './order-status-badge';

/** Compact pending-order banner for the cart page; confirmation stays in chat. */
export function PendingOrderNotice({ order }: { readonly order: OrderData }) {
  return (
    <section
      aria-labelledby="cart-pending-order"
      className="mt-4 rounded-xl border border-gold/40 bg-gold/5 px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="cart-pending-order"
          className="font-serif text-base font-semibold text-ink"
        >
          Order awaiting confirmation
        </h2>
        <OrderStatusBadge status={order.status} />
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        Total {formatMoney(order.totalCents)}
        {order.expiresAt !== null
          ? ` - confirm before ${formatDateTime(order.expiresAt)}`
          : ''}
      </p>
      <p className="mt-1 text-xs leading-relaxed text-ink-soft">
        Confirmation happens in the chat. Changing the cart before confirming
        can invalidate this review.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <a
          href="/chat"
          className="rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-strong"
        >
          Review in chat
        </a>
        <a
          href={`/orders/${order.orderId}`}
          className="rounded-md border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand hover:text-brand"
        >
          Order details
        </a>
      </div>
    </section>
  );
}
