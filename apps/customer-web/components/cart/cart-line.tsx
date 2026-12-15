'use client';

import { CART_MAX_QUANTITY, type CartLineData } from '@tablemate/contracts';
import { formatMoney } from '../../lib/format/money';

export function CartLine({
  line,
  busy,
  onChangeQuantity,
  onRemove,
}: {
  readonly line: CartLineData;
  readonly busy: boolean;
  readonly onChangeQuantity: (quantity: number) => void;
  readonly onRemove: () => void;
}) {
  const canDecrease = !busy && line.available && line.quantity > 1;
  const canIncrease =
    !busy && line.available && line.quantity < CART_MAX_QUANTITY;

  return (
    <li className="px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-medium text-ink">{line.name}</p>
          <p className="text-xs text-ink-soft">
            {formatMoney(line.unitPriceCents)} each
          </p>
          {!line.available ? (
            <p className="mt-1 text-xs font-semibold text-unavailable">
              Currently unavailable
            </p>
          ) : null}
        </div>
        <p className="shrink-0 text-sm font-semibold text-ink">
          {formatMoney(line.lineTotalCents)}
        </p>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={`Decrease ${line.name} quantity`}
            onClick={() => onChangeQuantity(line.quantity - 1)}
            disabled={!canDecrease}
            className="h-8 w-8 rounded-md border border-line bg-white text-base font-semibold text-ink hover:border-brand hover:text-brand disabled:cursor-not-allowed disabled:opacity-40"
          >
            -
          </button>
          <span
            aria-live="polite"
            className="min-w-8 text-center text-sm font-semibold text-ink"
          >
            {line.quantity}
          </span>
          <button
            type="button"
            aria-label={`Increase ${line.name} quantity`}
            onClick={() => onChangeQuantity(line.quantity + 1)}
            disabled={!canIncrease}
            className="h-8 w-8 rounded-md border border-line bg-white text-base font-semibold text-ink hover:border-brand hover:text-brand disabled:cursor-not-allowed disabled:opacity-40"
          >
            +
          </button>
        </div>

        <button
          type="button"
          onClick={onRemove}
          disabled={busy}
          className="rounded-md border border-line bg-white px-3 py-1.5 text-xs font-semibold text-unavailable hover:border-unavailable hover:bg-unavailable/5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Remove
        </button>
      </div>
    </li>
  );
}
