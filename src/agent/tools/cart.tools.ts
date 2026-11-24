import { tool } from 'ai';
import { z } from 'zod';
import { menuItemIdSchema } from '../../domain/types.js';
import type { Logger } from '../../logging/logger.js';
import type { CartService } from '../../services/cart.service.js';
import { runTool } from './result.js';

const cartSessionContextSchema = z.strictObject({
  sessionId: z.string().trim().min(1).max(128),
});

export const addToCartParameters = z.strictObject({
  menuItemId: menuItemIdSchema.describe('The ID of the menu item to add.'),
  quantity: z.number().int().min(1).max(20).describe('How many to add.'),
});

export const removeFromCartParameters = z.strictObject({
  menuItemId: menuItemIdSchema.describe('The ID of the menu item to remove from the cart.'),
});

export const updateCartQuantityParameters = z.strictObject({
  menuItemId: menuItemIdSchema.describe('The ID of the menu item in the cart.'),
  quantity: z.number().int().min(1).max(20).describe('The new total quantity for this item.'),
});

export const getCartParameters = z.strictObject({});

export interface CartToolOptions {
  readonly cartService: CartService;
  readonly logger?: Logger | undefined;
}

/** Cart tools take ownership only from validated application-supplied context. */
export function createCartTools({ cartService, logger }: CartToolOptions) {
  const context = { contextSchema: cartSessionContextSchema, strict: true } as const;

  return {
    add_to_cart: tool({
      ...context,
      description: 'Add an available menu item to the customer cart.',
      inputSchema: addToCartParameters,
      execute: ({ menuItemId, quantity }, { context: { sessionId } }) =>
        runTool('add_to_cart', logger, () =>
          cartService.addItem(sessionId, menuItemId, quantity),
        ),
    }),
    remove_from_cart: tool({
      ...context,
      description: 'Remove a menu item line from the customer cart.',
      inputSchema: removeFromCartParameters,
      execute: ({ menuItemId }, { context: { sessionId } }) =>
        runTool('remove_from_cart', logger, () =>
          cartService.removeItem(sessionId, menuItemId),
        ),
    }),
    update_cart_quantity: tool({
      ...context,
      description: 'Set the total quantity for a menu item already in the cart.',
      inputSchema: updateCartQuantityParameters,
      execute: ({ menuItemId, quantity }, { context: { sessionId } }) =>
        runTool('update_cart_quantity', logger, () =>
          cartService.updateQuantity(sessionId, menuItemId, quantity),
        ),
    }),
    get_cart: tool({
      ...context,
      description: 'Get the current customer cart and authoritative totals.',
      inputSchema: getCartParameters,
      execute: (_input, { context: { sessionId } }) =>
        runTool('get_cart', logger, () => cartService.getCart(sessionId)),
    }),
  };
}

export type CartToolSet = ReturnType<typeof createCartTools>;
