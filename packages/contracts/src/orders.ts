import { z } from 'zod';
import {
  CART_MAX_ITEMS,
  CART_MAX_LINES,
  CART_MAX_QUANTITY,
} from './cart.js';
import { currencySchema, menuItemIdSchema } from './menu.js';

export const ORDER_STATUSES = [
  'DRAFT',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'CANCELLED',
] as const;
export const orderStatusSchema = z.enum(ORDER_STATUSES);
export type OrderStatusData = z.infer<typeof orderStatusSchema>;

const nonNegativeInt = (max: number) =>
  z.number().int().nonnegative().max(max);

const orderIdSchema = z
  .string()
  .trim()
  .regex(
    /^ord_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    { error: 'must be ord_ followed by a lowercase UUID' },
  );

export const orderLineDataSchema = z
  .strictObject({
    menuItemId: menuItemIdSchema,
    name: z.string().trim().min(1).max(80),
    quantity: z.number().int().min(1).max(CART_MAX_QUANTITY),
    unitPriceCents: nonNegativeInt(10_000_000),
    lineTotalCents: nonNegativeInt(200_000_000),
  })
  .superRefine((line, ctx) => {
    if (line.lineTotalCents !== line.unitPriceCents * line.quantity) {
      ctx.addIssue({
        code: 'custom',
        path: ['lineTotalCents'],
        message: 'must equal unitPriceCents * quantity',
      });
    }
  });
export type OrderLineData = z.infer<typeof orderLineDataSchema>;

/**
 * Public order snapshot. Session ownership, the cart fingerprint, and every
 * confirmation identifier stay server-side; only the order's own public ID and
 * authoritative amounts cross the HTTP boundary.
 */
export const orderDataSchema = z
  .strictObject({
    orderId: orderIdSchema,
    status: orderStatusSchema,
    lines: z.array(orderLineDataSchema).min(1).max(CART_MAX_LINES).readonly(),
    itemCount: nonNegativeInt(CART_MAX_ITEMS),
    subtotalCents: nonNegativeInt(200_000_000),
    totalCents: nonNegativeInt(200_000_000),
    currency: currencySchema,
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    expiresAt: z.iso.datetime().nullable(),
    confirmedAt: z.iso.datetime().nullable(),
    cancelledAt: z.iso.datetime().nullable(),
  })
  .superRefine((order, ctx) => {
    const itemCount = order.lines.reduce((sum, line) => sum + line.quantity, 0);
    const subtotalCents = order.lines.reduce(
      (sum, line) => sum + line.lineTotalCents,
      0,
    );

    if (order.itemCount !== itemCount) {
      ctx.addIssue({
        code: 'custom',
        path: ['itemCount'],
        message: 'must equal the sum of line quantities',
      });
    }
    if (order.subtotalCents !== subtotalCents) {
      ctx.addIssue({
        code: 'custom',
        path: ['subtotalCents'],
        message: 'must equal the sum of line totals',
      });
    }
    if (order.totalCents !== order.subtotalCents) {
      ctx.addIssue({
        code: 'custom',
        path: ['totalCents'],
        message: 'must equal subtotalCents in the MVP',
      });
    }
    if (
      order.status === 'PENDING_CONFIRMATION' &&
      order.expiresAt === null
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['expiresAt'],
        message: 'is required while confirmation is pending',
      });
    }
    if (order.status === 'CONFIRMED' && order.confirmedAt === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmedAt'],
        message: 'is required for a confirmed order',
      });
    }
    if (order.status === 'CANCELLED' && order.cancelledAt === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['cancelledAt'],
        message: 'is required for a cancelled order',
      });
    }
  });
export type OrderData = z.infer<typeof orderDataSchema>;

export const orderParamsSchema = z.strictObject({
  orderId: orderIdSchema,
});
export type OrderParams = z.infer<typeof orderParamsSchema>;

export const orderResponseDataSchema = z.strictObject({
  order: orderDataSchema,
});
export type OrderResponseData = z.infer<typeof orderResponseDataSchema>;

export const pendingOrderResponseDataSchema = z.strictObject({
  order: orderDataSchema.nullable(),
});
export type PendingOrderResponseData = z.infer<
  typeof pendingOrderResponseDataSchema
>;
