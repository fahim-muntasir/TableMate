import type { OrderStatusData } from '@tablemate/contracts';
import {
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TONES,
} from '../../lib/orders/status';

export function OrderStatusBadge({
  status,
}: {
  readonly status: OrderStatusData;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${ORDER_STATUS_TONES[status]}`}
    >
      {ORDER_STATUS_LABELS[status]}
    </span>
  );
}
