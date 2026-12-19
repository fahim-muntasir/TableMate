import {
  CART_MAX_QUANTITY,
  apiEnvelopeSchema,
  cartItemParamsSchema,
  cartResponseDataSchema,
  updateCartItemBodySchema,
  type CartData,
} from '@tablemate/contracts';
import {
  createBrowserClient,
  type BrowserClientOptions,
} from '../http/browser-client';
import { WebApiError } from '../web-api-error';

const LOAD_ERROR = 'We could not load your cart right now. Please try again.';
const UPDATE_ERROR =
  'We could not update that item right now. Please try again.';
const REMOVE_ERROR =
  'We could not remove that item right now. Please try again.';
const ADD_ERROR =
  'We could not add that item to your cart right now. Please try again.';
const INVALID_ITEM = 'That cart item is not valid.';
const INVALID_QUANTITY = `Quantity must be a whole number between 1 and ${CART_MAX_QUANTITY}.`;

export interface CartApi {
  getCart(): Promise<CartData>;
  addItem(menuItemId: string, quantity: number): Promise<CartData>;
  updateQuantity(menuItemId: string, quantity: number): Promise<CartData>;
  removeItem(menuItemId: string): Promise<CartData>;
}

function validatedItemId(menuItemId: string): string {
  const parsed = cartItemParamsSchema.safeParse({ menuItemId });
  if (!parsed.success) {
    throw new WebApiError(INVALID_ITEM, false);
  }
  return parsed.data.menuItemId;
}

function validatedQuantity(quantity: number): number {
  const parsed = updateCartItemBodySchema.safeParse({ quantity });
  if (!parsed.success) {
    throw new WebApiError(INVALID_QUANTITY, false);
  }
  return parsed.data.quantity;
}

function itemPath(menuItemId: string): string {
  return `/api/v1/cart/items/${encodeURIComponent(menuItemId)}`;
}

/**
 * Browser cart adapter. Quantities are absolute values, and every response is
 * the backend's authoritative cart; the browser never calculates a total.
 */
export function createCartApi(options: BrowserClientOptions = {}): CartApi {
  const client = createBrowserClient(options);

  return {
    async getCart() {
      const data = await client.get(
        '/api/v1/cart',
        apiEnvelopeSchema(cartResponseDataSchema),
        LOAD_ERROR,
      );

      return data.cart;
    },

    async addItem(menuItemId, quantity) {
      const id = validatedItemId(menuItemId);
      const value = validatedQuantity(quantity);

      const data = await client.mutate(
        '/api/v1/cart/items',
        { method: 'POST', body: { menuItemId: id, quantity: value } },
        apiEnvelopeSchema(cartResponseDataSchema),
        ADD_ERROR,
      );

      return data.cart;
    },

    async updateQuantity(menuItemId, quantity) {
      const id = validatedItemId(menuItemId);
      const value = validatedQuantity(quantity);

      const data = await client.mutate(
        itemPath(id),
        { method: 'PATCH', body: { quantity: value } },
        apiEnvelopeSchema(cartResponseDataSchema),
        UPDATE_ERROR,
      );

      return data.cart;
    },

    async removeItem(menuItemId) {
      const id = validatedItemId(menuItemId);

      const data = await client.mutate(
        itemPath(id),
        { method: 'DELETE' },
        apiEnvelopeSchema(cartResponseDataSchema),
        REMOVE_ERROR,
      );

      return data.cart;
    },
  };
}
