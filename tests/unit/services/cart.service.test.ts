import { describe, expect, it } from 'vitest';
import { MENU_ITEMS } from '../../../src/data/menu.js';
import { DomainError } from '../../../src/domain/errors.js';
import { createCartService, MAX_CART_ITEMS, MAX_CART_LINES } from '../../../src/services/cart.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';

const service = createCartService(createMenuService());

function expectCartError(run: () => unknown, code: DomainError['code']): void {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code });
    return;
  }

  throw new Error(`Expected cart operation to fail with ${code}`);
}

describe('CartService', () => {
  it('adds an available menu item using the authoritative menu price', () => {
    const cart = service.addItem('session-customer-a', 'chicken_biryani', 2);

    expect(cart).toEqual({
      lines: [
        {
          menuItemId: 'chicken_biryani',
          name: 'Chicken Biryani',
          quantity: 2,
          unitPriceCents: 48_000,
          lineTotalCents: 96_000,
          available: true,
        },
      ],
      itemCount: 2,
      subtotalCents: 96_000,
      totalCents: 96_000,
      currency: 'BDT',
    });
  });

  it('merges repeated additions of the same item', () => {
    const first = service.addItem('session-merge', 'beguni', 2);
    const second = service.addItem('session-merge', 'beguni', 3);

    expect(first.itemCount).toBe(2);
    expect(second.lines).toHaveLength(1);
    expect(second.lines[0]).toMatchObject({
      menuItemId: 'beguni',
      quantity: 5,
      unitPriceCents: 18_000,
      lineTotalCents: 90_000,
    });
    expect(second.subtotalCents).toBe(90_000);
  });

  it('rejects unknown and malformed menu item IDs without changing the cart', () => {
    expectCartError(
      () => service.addItem('session-invalid-menu', 'imaginary_biryani', 1),
      'MENU_ITEM_NOT_FOUND',
    );
    expectCartError(
      () => service.addItem('session-invalid-menu', 'Chicken Biryani', 1),
      'VALIDATION_ERROR',
    );
    expect(service.getCart('session-invalid-menu').lines).toEqual([]);
  });

  it('rejects unavailable items', () => {
    expectCartError(
      () => service.addItem('session-unavailable', 'mutton_kacchi', 1),
      'ITEM_UNAVAILABLE',
    );
    expect(service.getCart('session-unavailable').lines).toEqual([]);
  });

  it.each([0, -1, 1.5, 21, Number.NaN])(
    'rejects invalid quantity %s without changing the cart',
    (quantity) => {
      const sessionId = `session-invalid-quantity-${String(quantity)}`;
      service.addItem(sessionId, 'beguni', 1);

      expectCartError(
        () => service.addItem(sessionId, 'beguni', quantity),
        'INVALID_QUANTITY',
      );
      expect(service.getCart(sessionId).lines[0]?.quantity).toBe(1);
    },
  );

  it('rejects requests that exceed available stock without mutation', () => {
    expectCartError(
      () => service.addItem('session-stock', 'beef_steak', 4),
      'INSUFFICIENT_STOCK',
    );
    service.addItem('session-stock', 'beef_steak', 2);

    expectCartError(
      () => service.addItem('session-stock', 'beef_steak', 2),
      'INSUFFICIENT_STOCK',
    );
    expect(service.getCart('session-stock').lines[0]?.quantity).toBe(2);
  });

  it('enforces the per-line quantity limit when repeated additions merge', () => {
    const sessionId = 'session-line-quantity-limit';
    service.addItem(sessionId, 'beguni', 20);

    expectCartError(
      () => service.addItem(sessionId, 'beguni', 1),
      'CART_LIMIT_EXCEEDED',
    );
    expect(service.getCart(sessionId).lines[0]?.quantity).toBe(20);
  });

  it('updates quantities and removes items', () => {
    service.addItem('session-mutations', 'beguni', 2);
    service.addItem('session-mutations', 'masala_chai', 1);

    const updated = service.updateQuantity('session-mutations', 'beguni', 4);
    const removed = service.removeItem('session-mutations', 'masala_chai');

    expect(updated.itemCount).toBe(5);
    expect(updated.lines[0]?.quantity).toBe(4);
    expect(removed.lines.map((line) => line.menuItemId)).toEqual(['beguni']);
    expect(removed.itemCount).toBe(4);
  });

  it('rejects updating or removing an item that is not in the cart', () => {
    expectCartError(
      () => service.updateQuantity('session-empty', 'beguni', 2),
      'CART_ITEM_NOT_FOUND',
    );
    expectCartError(
      () => service.removeItem('session-empty', 'beguni'),
      'CART_ITEM_NOT_FOUND',
    );
  });

  it('rejects invalid quantity updates without changing the cart', () => {
    const sessionId = 'session-invalid-update';
    service.addItem(sessionId, 'beguni', 3);

    expectCartError(
      () => service.updateQuantity(sessionId, 'beguni', 0),
      'INVALID_QUANTITY',
    );
    expect(service.getCart(sessionId).lines[0]?.quantity).toBe(3);
  });

  it('enforces the maximum number of cart lines without mutation', () => {
    const sessionId = 'session-line-limit';
    const availableItems = MENU_ITEMS.filter((item) => item.isAvailable);

    for (const item of availableItems.slice(0, MAX_CART_LINES)) {
      service.addItem(sessionId, item.id, 1);
    }
    const before = service.getCart(sessionId);
    const nextItem = availableItems[MAX_CART_LINES];

    expect(nextItem).toBeDefined();
    expectCartError(
      () => service.addItem(sessionId, nextItem?.id ?? '', 1),
      'CART_LIMIT_EXCEEDED',
    );
    expect(service.getCart(sessionId)).toEqual(before);
  });

  it('enforces the maximum total item count on add and update', () => {
    const sessionId = 'session-item-limit';
    service.addItem(sessionId, 'lemon_iced_tea', 20);
    service.addItem(sessionId, 'chicken_biryani', 20);
    service.addItem(sessionId, 'mango_lassi', 10);
    const before = service.getCart(sessionId);

    expect(before.itemCount).toBe(MAX_CART_ITEMS);
    expectCartError(
      () => service.addItem(sessionId, 'masala_chai', 1),
      'CART_LIMIT_EXCEEDED',
    );
    expectCartError(
      () => service.updateQuantity(sessionId, 'mango_lassi', 11),
      'CART_LIMIT_EXCEEDED',
    );
    expect(service.getCart(sessionId)).toEqual(before);
  });

  it('returns empty carts and clears only the selected session cart', () => {
    const sessionA = 'session-clear-a';
    const sessionB = 'session-clear-b';
    service.addItem(sessionA, 'beguni', 1);
    service.addItem(sessionB, 'masala_chai', 2);

    const cleared = service.clearCart(sessionA);

    expect(cleared.lines).toEqual([]);
    expect(cleared.itemCount).toBe(0);
    expect(cleared.subtotalCents).toBe(0);
    expect(cleared.totalCents).toBe(0);
    expect(service.getCart(sessionB).lines[0]?.menuItemId).toBe('masala_chai');
  });

  it('calculates subtotal and total from backend menu prices', () => {
    service.addItem('session-totals', 'beguni', 2);
    service.addItem('session-totals', 'masala_chai', 1);

    expect(service.calculateSubtotal('session-totals')).toBe(42_000);
    expect(service.calculateTotal('session-totals')).toBe(42_000);
  });

  it('rejects missing session IDs as controlled validation errors', () => {
    expectCartError(() => service.getCart(''), 'VALIDATION_ERROR');
    expectCartError(() => service.clearCart('  '), 'VALIDATION_ERROR');
  });
});
