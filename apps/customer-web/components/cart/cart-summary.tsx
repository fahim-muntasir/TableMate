import type { CartData } from '@tablemate/contracts';
import { formatMoney } from '../../lib/format/money';

export function CartSummary({ cart }: { readonly cart: CartData }) {
  return (
    <dl
      aria-label="Cart totals"
      className="mt-4 rounded-xl border border-line bg-white px-4 py-3 text-sm"
    >
      <div className="flex justify-between">
        <dt className="text-ink-soft">Items</dt>
        <dd className="text-ink">{cart.itemCount}</dd>
      </div>
      <div className="mt-1 flex justify-between">
        <dt className="text-ink-soft">Subtotal</dt>
        <dd className="text-ink">{formatMoney(cart.subtotalCents)}</dd>
      </div>
      <div className="mt-2 flex justify-between border-t border-line pt-2 text-base font-semibold">
        <dt>Total</dt>
        <dd>{formatMoney(cart.totalCents)}</dd>
      </div>
    </dl>
  );
}
