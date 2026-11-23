import { describe, expect, it } from 'vitest';
import { MENU_ITEMS } from '../../../src/data/menu.js';
import {
  cartLineSchema,
  cartViewSchema,
  customerPreferencesSchema,
  menuItemSchema,
  menuSchema,
  orderDraftSchema,
  orderLineSchema,
  orderSchema,
  type MenuItem,
} from '../../../src/domain/types.js';

const baseItem = MENU_ITEMS[0]!;

const validOrderLine = {
  menuItemId: 'chicken_biryani',
  name: 'Chicken Biryani',
  unitPriceCents: 48000,
  quantity: 2,
  lineTotalCents: 96000,
};

const validCartView = {
  lines: [
    {
      menuItemId: 'chicken_biryani',
      name: 'Chicken Biryani',
      quantity: 2,
      unitPriceCents: 48000,
      lineTotalCents: 96000,
      available: true,
    },
  ],
  itemCount: 2,
  subtotalCents: 96000,
  totalCents: 96000,
  currency: 'BDT',
};

const validDraft = {
  draftId: 'draft_00000000-0000-4000-8000-000000000001',
  sessionId: 'sess_00000000-0000-4000-8000-000000000002',
  version: 1,
  status: 'open',
  lines: [validOrderLine],
  itemCount: 2,
  subtotalCents: 96000,
  totalCents: 96000,
  currency: 'BDT',
  cartFingerprint: 'chicken_biryani:2',
  createdAt: '2026-11-22T00:00:00.000Z',
};

const validOrder = {
  orderId: 'ord_00000000-0000-4000-8000-000000000003',
  sessionId: 'sess_00000000-0000-4000-8000-000000000002',
  draftId: 'draft_00000000-0000-4000-8000-000000000001',
  draftVersion: 1,
  status: 'placed',
  lines: [validOrderLine],
  itemCount: 2,
  totalCents: 96000,
  currency: 'BDT',
  placedAt: '2026-11-22T00:05:00.000Z',
  idempotencyKey: 'draft_00000000-0000-4000-8000-000000000001:1',
};

function withItem(overrides: Partial<MenuItem>): MenuItem {
  return {
    ...baseItem,
    ...overrides,
    ingredients: overrides.ingredients ?? [...baseItem.ingredients],
    dietaryTags: overrides.dietaryTags ?? [...baseItem.dietaryTags],
    allergens: overrides.allergens ?? [...baseItem.allergens],
    preferenceTags: overrides.preferenceTags ?? [...baseItem.preferenceTags],
  };
}

function rawItem(overrides: Record<string, unknown>): unknown {
  return { ...baseItem, ...overrides };
}

describe('menuItemSchema', () => {
  it('accepts a valid menu item', () => {
    expect(menuItemSchema.safeParse(baseItem).success).toBe(true);
  });

  it('rejects a negative price', () => {
    const result = menuItemSchema.safeParse(rawItem({ priceCents: -1 }));

    expect(result.success).toBe(false);
  });

  it('rejects a non-integer price', () => {
    const result = menuItemSchema.safeParse(rawItem({ priceCents: 1250.5 }));

    expect(result.success).toBe(false);
  });

  it('rejects an unsupported currency', () => {
    const result = menuItemSchema.safeParse(rawItem({ currency: 'USD' }));

    expect(result.success).toBe(false);
  });

  it('rejects an unknown category', () => {
    const result = menuItemSchema.safeParse(rawItem({ category: 'sides' }));

    expect(result.success).toBe(false);
  });

  it('rejects availability that disagrees with stock', () => {
    const result = menuItemSchema.safeParse(
      rawItem({ isAvailable: false, stockQuantity: 4 }),
    );

    expect(result.success).toBe(false);
  });

  it('rejects a vegetarian flag that disagrees with tags', () => {
    const result = menuItemSchema.safeParse(rawItem({ isVegetarian: false }));

    expect(result.success).toBe(false);
  });

  it('rejects a spicy flag that disagrees with tags', () => {
    const result = menuItemSchema.safeParse(rawItem({ isSpicy: true }));

    expect(result.success).toBe(false);
  });

  it('rejects duplicate dietary tags', () => {
    const result = menuItemSchema.safeParse(
      rawItem({ dietaryTags: ['vegetarian', 'vegetarian'] }),
    );

    expect(result.success).toBe(false);
  });

  it('rejects an empty ingredient list', () => {
    const result = menuItemSchema.safeParse(rawItem({ ingredients: [] }));

    expect(result.success).toBe(false);
  });

  it('rejects unknown fields', () => {
    const result = menuItemSchema.safeParse(rawItem({ secretPrice: 1 }));

    expect(result.success).toBe(false);
  });

  it('accepts a valid item after an override', () => {
    const result = menuItemSchema.safeParse(
      withItem({ stockQuantity: 7, isAvailable: true }),
    );

    expect(result.success).toBe(true);
  });
});

describe('menuSchema', () => {
  it('accepts the mock menu', () => {
    expect(menuSchema.safeParse(MENU_ITEMS).success).toBe(true);
  });

  it('rejects duplicate menu item IDs', () => {
    const result = menuSchema.safeParse([baseItem, baseItem]);

    expect(result.success).toBe(false);
  });

  it('rejects an empty menu', () => {
    expect(menuSchema.safeParse([]).success).toBe(false);
  });
});

describe('customerPreferencesSchema', () => {
  it('accepts valid dietary and customer preferences', () => {
    const result = customerPreferencesSchema.safeParse({
      dietary: {
        requiredTags: ['vegetarian'],
        excludedAllergens: ['peanut'],
      },
      preferredTags: ['spicy', 'light'],
      maxPriceCents: 50000,
      category: 'mains',
    });

    expect(result.success).toBe(true);
  });

  it('rejects duplicate required dietary tags', () => {
    const result = customerPreferencesSchema.safeParse({
      dietary: {
        requiredTags: ['vegetarian', 'vegetarian'],
        excludedAllergens: [],
      },
      preferredTags: [],
    });

    expect(result.success).toBe(false);
  });

  it('rejects a negative budget', () => {
    const result = customerPreferencesSchema.safeParse({
      dietary: { requiredTags: [], excludedAllergens: [] },
      preferredTags: [],
      maxPriceCents: -1,
    });

    expect(result.success).toBe(false);
  });
});

describe('cart schemas', () => {
  it('accepts a valid cart line', () => {
    expect(
      cartLineSchema.safeParse({
        menuItemId: 'chicken_biryani',
        quantity: 2,
      }).success,
    ).toBe(true);
  });

  it('rejects quantity zero and quantities above the limit', () => {
    expect(
      cartLineSchema.safeParse({
        menuItemId: 'chicken_biryani',
        quantity: 0,
      }).success,
    ).toBe(false);
    expect(
      cartLineSchema.safeParse({
        menuItemId: 'chicken_biryani',
        quantity: 21,
      }).success,
    ).toBe(false);
  });

  it('accepts a consistent cart view', () => {
    expect(cartViewSchema.safeParse(validCartView).success).toBe(true);
  });

  it('rejects a cart view with an inconsistent subtotal', () => {
    const result = cartViewSchema.safeParse({
      ...validCartView,
      subtotalCents: 1,
    });

    expect(result.success).toBe(false);
  });
});

describe('order schemas', () => {
  it('accepts a valid order line', () => {
    expect(orderLineSchema.safeParse(validOrderLine).success).toBe(true);
  });

  it('rejects an order line with an incorrect line total', () => {
    const result = orderLineSchema.safeParse({
      ...validOrderLine,
      lineTotalCents: 1,
    });

    expect(result.success).toBe(false);
  });

  it('accepts a valid order draft', () => {
    expect(orderDraftSchema.safeParse(validDraft).success).toBe(true);
  });

  it('rejects a draft with an inconsistent item count', () => {
    const result = orderDraftSchema.safeParse({
      ...validDraft,
      itemCount: 1,
    });

    expect(result.success).toBe(false);
  });

  it('accepts a valid placed order', () => {
    expect(orderSchema.safeParse(validOrder).success).toBe(true);
  });

  it('rejects an unknown order status', () => {
    const result = orderSchema.safeParse({
      ...validOrder,
      status: 'cancelled',
    });

    expect(result.success).toBe(false);
  });

  it('rejects an order with an inconsistent total', () => {
    const result = orderSchema.safeParse({
      ...validOrder,
      totalCents: 1,
    });

    expect(result.success).toBe(false);
  });
});
