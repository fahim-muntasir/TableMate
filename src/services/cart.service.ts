import { z } from 'zod';
import { DomainError, validationError } from '../domain/errors.js';
import {
  cartLineSchema,
  cartViewSchema,
  CURRENCY,
  type CartLine,
  type CartView,
} from '../domain/types.js';
import type { MenuService } from './menu.service.js';

export const MAX_CART_LINES = 20;
export const MAX_CART_ITEMS = 50;

const sessionIdSchema = z.string().trim().min(1).max(128);

export interface CartService {
  addItem(sessionId: string, menuItemId: string, quantity: number): CartView;
  removeItem(sessionId: string, menuItemId: string): CartView;
  updateQuantity(
    sessionId: string,
    menuItemId: string,
    quantity: number,
  ): CartView;
  getCart(sessionId: string): CartView;
  clearCart(sessionId: string): CartView;
  calculateSubtotal(sessionId: string): number;
  calculateTotal(sessionId: string): number;
}

function validateSessionId(sessionId: string): string {
  const result = sessionIdSchema.safeParse(sessionId);

  if (!result.success) {
    throw validationError('A valid customer session is required.');
  }

  return result.data;
}

function validateCartLine(menuItemId: string, quantity: number): CartLine {
  const result = cartLineSchema.safeParse({ menuItemId, quantity });

  if (!result.success) {
    const quantityError = result.error.issues.some(
      (issue) => issue.path[0] === 'quantity',
    );
    if (quantityError) {
      throw new DomainError(
        'INVALID_QUANTITY',
        'Quantity must be a whole number between 1 and 20.',
      );
    }

    throw validationError('The menu item ID is invalid.');
  }

  return result.data;
}

function itemCount(lines: Iterable<CartLine>): number {
  let count = 0;
  for (const line of lines) {
    count += line.quantity;
  }
  return count;
}

function itemCountFromMap(lines: ReadonlyMap<string, number>): number {
  let count = 0;
  for (const quantity of lines.values()) {
    count += quantity;
  }
  return count;
}

export function createCartService(menuService: MenuService): CartService {
  const carts = new Map<string, Map<string, number>>();

  function currentLines(sessionId: string): Map<string, number> {
    return new Map(carts.get(sessionId) ?? []);
  }

  function buildCartView(lines: ReadonlyMap<string, number>): CartView {
    const viewLines = [...lines.entries()].map(([menuItemId, quantity]) => {
      const item = menuService.getMenuItem(menuItemId);
      return {
        menuItemId: item.id,
        name: item.name,
        quantity,
        unitPriceCents: item.priceCents,
        lineTotalCents: item.priceCents * quantity,
        available: item.isAvailable,
      };
    });
    const subtotalCents = viewLines.reduce(
      (subtotal, line) => subtotal + line.lineTotalCents,
      0,
    );

    return cartViewSchema.parse({
      lines: viewLines,
      itemCount: itemCount(viewLines),
      subtotalCents,
      totalCents: subtotalCents,
      currency: CURRENCY,
    });
  }

  function validateAvailableAndStock(
    menuItemId: string,
    quantity: number,
  ): void {
    const item = menuService.getMenuItem(menuItemId);

    if (!item.isAvailable) {
      throw new DomainError('ITEM_UNAVAILABLE');
    }
    if (quantity > item.stockQuantity) {
      throw new DomainError('INSUFFICIENT_STOCK');
    }
  }

  function commit(sessionId: string, lines: Map<string, number>): CartView {
    // Build and validate before replacing state so a failed mutation is atomic.
    const view = buildCartView(lines);
    carts.set(sessionId, lines);
    return view;
  }

  function getCart(sessionId: string): CartView {
    const owner = validateSessionId(sessionId);
    return buildCartView(currentLines(owner));
  }

  return {
    addItem(sessionId, menuItemId, quantity) {
      const owner = validateSessionId(sessionId);
      const requested = validateCartLine(menuItemId, quantity);
      const existing = currentLines(owner);
      const nextQuantity =
        (existing.get(requested.menuItemId) ?? 0) + requested.quantity;

      validateAvailableAndStock(requested.menuItemId, nextQuantity);
      if (nextQuantity > 20) {
        throw new DomainError('CART_LIMIT_EXCEEDED');
      }

      const updated = new Map(existing);
      updated.set(requested.menuItemId, nextQuantity);
      if (
        updated.size > MAX_CART_LINES ||
        itemCountFromMap(updated) > MAX_CART_ITEMS
      ) {
        throw new DomainError('CART_LIMIT_EXCEEDED');
      }

      return commit(owner, updated);
    },

    removeItem(sessionId, menuItemId) {
      const owner = validateSessionId(sessionId);
      const line = validateCartLine(menuItemId, 1);
      const updated = currentLines(owner);

      if (!updated.has(line.menuItemId)) {
        throw new DomainError('CART_ITEM_NOT_FOUND');
      }

      updated.delete(line.menuItemId);
      return commit(owner, updated);
    },

    updateQuantity(sessionId, menuItemId, quantity) {
      const owner = validateSessionId(sessionId);
      const requested = validateCartLine(menuItemId, quantity);
      const updated = currentLines(owner);

      if (!updated.has(requested.menuItemId)) {
        throw new DomainError('CART_ITEM_NOT_FOUND');
      }

      validateAvailableAndStock(requested.menuItemId, requested.quantity);
      updated.set(requested.menuItemId, requested.quantity);
      if (itemCountFromMap(updated) > MAX_CART_ITEMS) {
        throw new DomainError('CART_LIMIT_EXCEEDED');
      }

      return commit(owner, updated);
    },

    getCart(sessionId) {
      return getCart(sessionId);
    },

    clearCart(sessionId) {
      const owner = validateSessionId(sessionId);
      carts.delete(owner);
      return buildCartView(new Map());
    },

    calculateSubtotal(sessionId) {
      return getCart(sessionId).subtotalCents;
    },

    calculateTotal(sessionId) {
      return getCart(sessionId).totalCents;
    },
  };
}
