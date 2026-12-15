import type { OrderData } from '@tablemate/contracts';
import { formatMoney } from '../../lib/format/money';

/**
 * Displays the authoritative order snapshot. Every amount is read from the
 * backend DTO; this component never recalculates a line or total.
 */
export function OrderSummary({ order }: { readonly order: OrderData }) {
  return (
    <div className="mt-3">
      <ul className="divide-y divide-line rounded-lg border border-line bg-white">
        {order.lines.map((line) => (
          <li
            key={line.menuItemId}
            className="flex items-start justify-between gap-3 px-3 py-2.5"
          >
            <div>
              <p className="text-sm font-medium text-ink">{line.name}</p>
              <p className="text-xs text-ink-soft">
                {formatMoney(line.unitPriceCents)} each x {line.quantity}
              </p>
            </div>
            <p className="text-sm font-semibold text-ink">
              {formatMoney(line.lineTotalCents)}
            </p>
          </li>
        ))}
      </ul>

      <dl aria-label="Order totals" className="mt-3 space-y-1 text-sm">
        <div className="flex justify-between">
          <dt className="text-ink-soft">Items</dt>
          <dd className="text-ink">{order.itemCount}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-ink-soft">Subtotal</dt>
          <dd className="text-ink">{formatMoney(order.subtotalCents)}</dd>
        </div>
        <div className="flex justify-between border-t border-line pt-2 font-semibold">
          <dt>Total</dt>
          <dd>{formatMoney(order.totalCents)}</dd>
        </div>
      </dl>
    </div>
  );
}
