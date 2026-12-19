import { z } from 'zod';
import {
  CURRENCY,
  ORDER_STATUSES,
  menuItemIdSchema,
  orderSchema,
  type Order,
} from './types.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const nonNegativeInt = (max: number) =>
  z.number().int().nonnegative().max(max);

export const publicOrderLineSchema = z
  .strictObject({
    menuItemId: menuItemIdSchema,
    name: text(80),
    quantity: z.number().int().min(1).max(20),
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
export type PublicOrderLine = z.infer<typeof publicOrderLineSchema>;

/**
 * Public order snapshot shared by the HTTP order routes and the presentation
 * builder. Session ownership, the cart fingerprint, and every confirmation
 * identifier stay server-side.
 */
export const publicOrderDataSchema = z
  .strictObject({
    orderId: z
      .string()
      .regex(
        /^ord_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
        { error: 'must be ord_ followed by a lowercase UUID' },
      ),
    status: z.enum(ORDER_STATUSES),
    lines: z.array(publicOrderLineSchema).min(1).max(20).readonly(),
    itemCount: nonNegativeInt(50),
    subtotalCents: nonNegativeInt(200_000_000),
    totalCents: nonNegativeInt(200_000_000),
    currency: z.literal(CURRENCY),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    expiresAt: z.iso.datetime().nullable(),
    confirmedAt: z.iso.datetime().nullable(),
    cancelledAt: z.iso.datetime().nullable(),
  })
  .superRefine((order, ctx) => {
    const itemCount = order.lines.reduce(
      (sum, line) => sum + line.quantity,
      0,
    );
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
export type PublicOrderData = z.infer<typeof publicOrderDataSchema>;

/**
 * Projects an internal order snapshot onto the public shape. Invalid snapshots
 * are rejected instead of leaking internal fields or inconsistent totals.
 */
export function toOrderData(order: Order): PublicOrderData {
  const validated = orderSchema.parse(order);

  return publicOrderDataSchema.parse({
    orderId: validated.orderId,
    status: validated.status,
    lines: validated.lines.map((line) => ({ ...line })),
    itemCount: validated.itemCount,
    subtotalCents: validated.subtotalCents,
    totalCents: validated.totalCents,
    currency: validated.currency,
    createdAt: validated.createdAt,
    updatedAt: validated.updatedAt,
    expiresAt: validated.expiresAt ?? null,
    confirmedAt: validated.confirmedAt ?? null,
    cancelledAt: validated.cancelledAt ?? null,
  });
}
