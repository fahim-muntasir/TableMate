import { describe, expect, it } from 'vitest';
import { createCartService } from '../../src/services/cart.service.js';
import { createMenuService } from '../../src/services/menu.service.js';
import { renderCart } from '../../src/cli/render.js';

describe('renderCart', () => {
  it('renders backend item prices, line totals, subtotal, and total', () => {
    const menuService = createMenuService();
    const cartService = createCartService(menuService);
    cartService.addItem('session_render', 'vegetable_samosa', 2);

    expect(renderCart(cartService.getCart('session_render'))).toBe([
      'Your cart:',
      '- Vegetable Samosa x 2 - BDT 150.00 each; line total BDT 300.00',
      'Items: 2',
      'Subtotal: BDT 300.00',
      'Total: BDT 300.00',
    ].join('\n'));
  });

  it('renders an empty-cart message', () => {
    const cartService = createCartService(createMenuService());
    expect(renderCart(cartService.getCart('session_render'))).toBe('Cart is empty.');
  });
});
