import type { OrderStatusData } from '@tablemate/contracts';

export const ORDER_STATUS_LABELS: Readonly<Record<OrderStatusData, string>> = {
  DRAFT: 'Draft',
  PENDING_CONFIRMATION: 'Awaiting confirmation',
  CONFIRMED: 'Confirmed',
  CANCELLED: 'Cancelled',
};

export const ORDER_STATUS_TONES: Readonly<Record<OrderStatusData, string>> = {
  DRAFT: 'border-line bg-parchment text-ink-soft',
  PENDING_CONFIRMATION: 'border-gold/40 bg-gold/10 text-gold',
  CONFIRMED: 'border-available/40 bg-available/10 text-available',
  CANCELLED: 'border-unavailable/40 bg-unavailable/10 text-unavailable',
};
