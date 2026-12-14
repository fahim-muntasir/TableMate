import { z } from 'zod';
import { currencySchema, menuItemIdSchema } from './menu.js';

/**
 * Public cart bounds. The backend cart service owns the same limits; the root
 * drift test keeps these values aligned without importing backend code here.
 */
export const CART_MAX_QUANTITY = 20;
export const CART_MAX_LINES = 20;
export const CART_MAX_ITEMS = 50;

const nonNegativeInt = (max: number) =>
  z.number().int().nonnegative().max(max);

/**
 * Authoritative cart line projection. Prices come from the backend menu and
 * line totals are validated so a client can never submit a different total.
 */
export const cartLineDataSchema = z
  .strictObject({
    menuItemId: menuItemIdSchema,
    name: z.string().trim().min(1).max(80),
    quantity: z.number().int().min(1).max(CART_MAX_QUANTITY),
    unitPriceCents: nonNegativeInt(10_000_000),
    lineTotalCents: nonNegativeInt(200_000_000),
    available: z.boolean(),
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
export type CartLineData = z.infer<typeof cartLineDataSchema>;

export const cartDataSchema = z
  .strictObject({
    lines: z.array(cartLineDataSchema).max(CART_MAX_LINES).readonly(),
    itemCount: nonNegativeInt(CART_MAX_ITEMS),
    subtotalCents: nonNegativeInt(200_000_000),
    totalCents: nonNegativeInt(200_000_000),
    currency: currencySchema,
  })
  .superRefine((cart, ctx) => {
    const itemCount = cart.lines.reduce((sum, line) => sum + line.quantity, 0);
    const subtotalCents = cart.lines.reduce(
      (sum, line) => sum + line.lineTotalCents,
      0,
    );

    if (cart.itemCount !== itemCount) {
      ctx.addIssue({
        code: 'custom',
        path: ['itemCount'],
        message: 'must equal the sum of line quantities',
      });
    }
    if (cart.subtotalCents !== subtotalCents) {
      ctx.addIssue({
        code: 'custom',
        path: ['subtotalCents'],
        message: 'must equal the sum of line totals',
      });
    }
    if (cart.totalCents !== cart.subtotalCents) {
      ctx.addIssue({
        code: 'custom',
        path: ['totalCents'],
        message: 'must equal subtotalCents in the MVP',
      });
    }
  });
export type CartData = z.infer<typeof cartDataSchema>;

export const cartItemParamsSchema = z.strictObject({
  menuItemId: menuItemIdSchema,
});
export type CartItemParams = z.infer<typeof cartItemParamsSchema>;

/**
 * Add and update bodies are strict. Client-supplied identity, tenant, price,
 * total, and confirmation fields are rejected instead of ignored.
 */
export const addCartItemBodySchema = z.strictObject({
  menuItemId: menuItemIdSchema,
  quantity: z.number().int().min(1).max(CART_MAX_QUANTITY),
});
export type AddCartItemBody = z.infer<typeof addCartItemBodySchema>;

export const updateCartItemBodySchema = z.strictObject({
  quantity: z.number().int().min(1).max(CART_MAX_QUANTITY),
});
export type UpdateCartItemBody = z.infer<typeof updateCartItemBodySchema>;

export const cartResponseDataSchema = z.strictObject({
  cart: cartDataSchema,
});
export type CartResponseData = z.infer<typeof cartResponseDataSchema>;
