import { describe, expect, it } from 'vitest';
import {
  addToCartParameters,
  createCartTools,
  getCartParameters,
  removeFromCartParameters,
  updateCartQuantityParameters,
} from '../../../../src/agent/tools/cart.tools.js';
import type { ToolResult } from '../../../../src/agent/tools/result.js';
import { createCartService } from '../../../../src/services/cart.service.js';
import { createMenuService } from '../../../../src/services/menu.service.js';

const cartService = createCartService(createMenuService());
const tools = createCartTools({ cartService });
type ToolName = keyof typeof tools;
type ExecuteShape = {
  execute(input: unknown, options: {
    toolCallId: string;
    messages: unknown[];
    context: { sessionId: string };
  }): Promise<ToolResult<unknown>> | ToolResult<unknown>;
};

async function execute(name: ToolName, input: unknown, sessionId = 'session_test') {
  const executable = tools[name] as unknown as ExecuteShape;
  return await executable.execute(input, {
    toolCallId: 'call_test',
    messages: [],
    context: { sessionId },
  });
}

describe('cart agent tools', () => {
  it('validates strict arguments and disallows model supplied prices or sessions', () => {
    expect(addToCartParameters.safeParse({ menuItemId: 'chicken_shashlik', quantity: 2 }).success).toBe(true);
    expect(addToCartParameters.safeParse({ menuItemId: 'chicken_shashlik', quantity: 0 }).success).toBe(false);
    expect(addToCartParameters.safeParse({ menuItemId: 'chicken_shashlik', quantity: 1, priceCents: 1 }).success).toBe(false);
    expect(addToCartParameters.safeParse({ menuItemId: 'chicken_shashlik', quantity: 1, sessionId: 'someone_else' }).success).toBe(false);
    expect(removeFromCartParameters.safeParse({ menuItemId: 'chicken_shashlik', sessionId: 'x' }).success).toBe(false);
    expect(updateCartQuantityParameters.safeParse({ menuItemId: 'chicken_shashlik', quantity: 2 }).success).toBe(true);
    expect(getCartParameters.safeParse({}).success).toBe(true);
    expect(getCartParameters.safeParse({ sessionId: 'x' }).success).toBe(false);
  });

  it('registers every cart tool with provider-strict schemas', () => {
    for (const definition of Object.values(tools)) {
      expect(definition.strict).toBe(true);
    }
  });

  it('adds available items using service prices and returns a structured result', async () => {
    const result = await execute('add_to_cart', { menuItemId: 'chicken_shashlik', quantity: 2 });

    expect(result).toMatchObject({ ok: true, data: { lines: [
      { menuItemId: 'chicken_shashlik', quantity: 2 },
    ] } });
    expect(cartService.getCart('session_test').lines[0]?.unitPriceCents).toBeGreaterThan(0);
  });

  it('returns a structured failure for unavailable or unknown items', async () => {
    const unavailable = await execute('add_to_cart', { menuItemId: 'mutton_kacchi', quantity: 1 });
    const unknown = await execute('add_to_cart', { menuItemId: 'unknown_item', quantity: 1 });

    expect(unavailable).toMatchObject({ ok: false, error: { code: 'ITEM_UNAVAILABLE' } });
    expect(unknown).toMatchObject({ ok: false, error: { code: 'MENU_ITEM_NOT_FOUND' } });
  });

  it('updates, removes, and retrieves cart state only for trusted session context', async () => {
    await execute('add_to_cart', { menuItemId: 'vegetable_samosa', quantity: 2 }, 'session_alpha');
    const updated = await execute('update_cart_quantity', { menuItemId: 'vegetable_samosa', quantity: 3 }, 'session_alpha');
    expect(updated).toMatchObject({ ok: true, data: { itemCount: 3 } });

    const isolatedCart = await execute('get_cart', {}, 'session_beta');
    expect(isolatedCart).toMatchObject({ ok: true, data: { lines: [], totalCents: 0 } });

    const removed = await execute('remove_from_cart', { menuItemId: 'vegetable_samosa' }, 'session_alpha');
    expect(removed).toMatchObject({ ok: true, data: { lines: [], totalCents: 0 } });
  });

  it('communicates controlled service failures without claiming success', async () => {
    const result = await execute('remove_from_cart', { menuItemId: 'chicken_shashlik' }, 'session_empty');
    expect(result).toMatchObject({ ok: false, error: { code: 'CART_ITEM_NOT_FOUND' } });
  });
});

