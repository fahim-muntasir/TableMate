import { describe, expect, it } from 'vitest';
import { MENU_ITEMS } from '../../../src/data/menu.js';
import { DomainError } from '../../../src/domain/errors.js';
import type { MenuCategory, MenuItem } from '../../../src/domain/types.js';
import {
  createMenuService,
  MAX_MENU_RESULTS,
  type ListMenuOptions,
} from '../../../src/services/menu.service.js';

const service = createMenuService();

const idsOf = (items: readonly MenuItem[]): string[] =>
  items.map((item) => item.id);

function expectDomainError(run: () => unknown): DomainError {
  try {
    run();
  } catch (error) {
    if (error instanceof DomainError) {
      return error;
    }

    throw error;
  }

  throw new Error('Expected the call to throw a DomainError');
}

function makeItem(
  overrides: Pick<MenuItem, 'id' | 'name' | 'category'> &
    Partial<MenuItem>,
): MenuItem {
  return {
    description: `${overrides.name} fixture`,
    priceCents: 10000,
    currency: 'BDT',
    isAvailable: true,
    isVegetarian: false,
    isSpicy: false,
    ingredients: ['water'],
    dietaryTags: [],
    allergens: [],
    preferenceTags: [],
    stockQuantity: 5,
    ...overrides,
  };
}

describe('menu service — defaults', () => {
  it('returns every available item and hides unavailable items by default', () => {
    const result = service.listMenu();

    expect(result.count).toBe(22);
    expect(result.items).toHaveLength(22);
    expect(result.truncated).toBe(false);
    expect(idsOf(result.items)).not.toContain('mutton_kacchi');
    expect(result.items.every((item) => item.isAvailable)).toBe(true);
  });

  it('orders results by category, then by name', () => {
    const result = service.listMenu();

    expect(idsOf(result.items).slice(0, 4)).toEqual([
      'beguni',
      'chicken_shashlik',
      'prawn_tempura',
      'vegetable_samosa',
    ]);

    const categoryOrder = result.items.map((item) => item.category);
    const expectedCategoryOrder = [
      ...categoryOrder.filter((category) => category === 'starters'),
      ...categoryOrder.filter((category) => category === 'mains'),
      ...categoryOrder.filter((category) => category === 'desserts'),
      ...categoryOrder.filter((category) => category === 'drinks'),
    ];

    expect(categoryOrder).toEqual(expectedCategoryOrder);
  });

  it('is deterministic across calls', () => {
    expect(idsOf(service.listMenu().items)).toEqual(
      idsOf(service.listMenu().items),
    );
  });

  it('returns a new array and the original menu items by reference', () => {
    const result = service.listMenu();

    expect(result.items).not.toBe(MENU_ITEMS);
    expect(result.items[0]).toBe(MENU_ITEMS[0]);
  });

  it('does not mutate the original menu data', () => {
    const before = idsOf(MENU_ITEMS);

    service.listMenu({ category: 'drinks', limit: 2 });
    service.listMenu({ availableOnly: false });
    service.listMenu({ excludedIngredients: ['milk'] });

    expect(idsOf(MENU_ITEMS)).toEqual(before);
    expect(Object.isFrozen(MENU_ITEMS)).toBe(true);
    expect(MENU_ITEMS.every((item) => Object.isFrozen(item))).toBe(true);
  });
});

describe('menu service — availability filter', () => {
  it('includes unavailable items when availableOnly is false', () => {
    const result = service.listMenu({ availableOnly: false });

    expect(result.count).toBe(23);
    expect(idsOf(result.items)).toContain('mutton_kacchi');
  });

  it('treats availableOnly: true the same as the default', () => {
    expect(idsOf(service.listMenu({ availableOnly: true }).items)).toEqual(
      idsOf(service.listMenu().items),
    );
  });
});

describe('menu service — category filter', () => {
  it.each([
    ['starters', 4],
    ['mains', 10],
    ['desserts', 4],
    ['drinks', 4],
  ] satisfies [MenuCategory, number][])(
    'returns only available %s items',
    (category, expectedCount) => {
      const result = service.listMenu({ category });

      expect(result.count).toBe(expectedCount);
      expect(result.items.every((item) => item.category === category)).toBe(
        true,
      );
      expect(result.items.every((item) => item.isAvailable)).toBe(true);
    },
  );

  it('counts unavailable items when availableOnly is false', () => {
    const result = service.listMenu({ category: 'mains', availableOnly: false });

    expect(result.count).toBe(11);
    expect(idsOf(result.items)).toContain('mutton_kacchi');
  });

  it('returns an empty list for a category with no matches', () => {
    const menuWithoutDrinks = MENU_ITEMS.filter(
      (item) => item.category !== 'drinks',
    );
    const result = createMenuService(menuWithoutDrinks).listMenu({
      category: 'drinks',
    });

    expect(result).toEqual({ items: [], count: 0, truncated: false });
  });
});

describe('menu service — budget filter', () => {
  it('includes items priced exactly at the maximum', () => {
    const result = service.listMenu({ maxPriceCents: 12000 });

    expect(idsOf(result.items)).toContain('mishti_doi');
    expect(result.count).toBe(6);
    expect(
      result.items.every((item) => item.priceCents <= 12000),
    ).toBe(true);
  });

  it('returns an empty list for a budget of zero', () => {
    const result = service.listMenu({ maxPriceCents: 0 });

    expect(result).toEqual({ items: [], count: 0, truncated: false });
  });

  it('filters out items above the budget', () => {
    const result = service.listMenu({ maxPriceCents: 9000 });

    expect(idsOf(result.items)).toEqual([
      'fresh_watermelon_juice',
      'lemon_iced_tea',
      'mango_lassi',
      'masala_chai',
    ]);
  });
});

describe('menu service — spicy and vegetarian filters', () => {
  it('keeps only spicy items when spicy is true', () => {
    const result = service.listMenu({ spicy: true });

    expect(result.count).toBe(5);
    expect(result.items.every((item) => item.isSpicy)).toBe(true);
    expect(idsOf(result.items)).toEqual([
      'chicken_shashlik',
      'beef_bhuna',
      'beef_tehari',
      'chicken_biryani',
      'fish_curry',
    ]);
  });

  it('keeps only non-spicy items when spicy is false', () => {
    const result = service.listMenu({ spicy: false });

    expect(result.count).toBe(17);
    expect(result.items.some((item) => item.isSpicy)).toBe(false);
  });

  it('counts unavailable spicy items when availableOnly is false', () => {
    const result = service.listMenu({ spicy: true, availableOnly: false });

    expect(result.count).toBe(6);
    expect(idsOf(result.items)).toContain('mutton_kacchi');
  });

  it('keeps only vegetarian items when vegetarian is true', () => {
    const result = service.listMenu({ vegetarian: true });

    expect(result.count).toBe(13);
    expect(result.items.every((item) => item.isVegetarian)).toBe(true);
  });

  it('keeps only non-vegetarian items when vegetarian is false', () => {
    const result = service.listMenu({ vegetarian: false });

    expect(result.count).toBe(9);
    expect(result.items.some((item) => item.isVegetarian)).toBe(false);
  });
});

describe('menu service — excluded ingredients', () => {
  it('excludes items whose ingredients contain an excluded term', () => {
    const result = service.listMenu({ excludedIngredients: ['milk'] });

    expect(result.count).toBe(18);
    expect(idsOf(result.items)).not.toContain('mishti_doi');
    expect(idsOf(result.items)).not.toContain('mango_lassi');
    expect(idsOf(result.items)).not.toContain('masala_chai');
  });

  it('matches partial ingredient names such as "milk powder"', () => {
    const result = service.listMenu({ excludedIngredients: ['milk'] });

    expect(idsOf(result.items)).not.toContain('gulab_jamun');
  });

  it('matches ingredient terms case-insensitively and trims whitespace', () => {
    const result = service.listMenu({ excludedIngredients: ['  CHICKEN  '] });

    expect(result.count).toBe(18);
    expect(idsOf(result.items)).not.toContain('chicken_shashlik');
    expect(idsOf(result.items)).not.toContain('chicken_biryani');
    expect(idsOf(result.items)).not.toContain('chicken_korma');
    expect(idsOf(result.items)).not.toContain('grilled_chicken_platter');
  });

  it('excludes the union of several terms', () => {
    const result = service.listMenu({
      excludedIngredients: ['milk', 'chicken'],
    });

    expect(result.count).toBe(14);
  });

  it('ignores terms that match no ingredient', () => {
    const result = service.listMenu({ excludedIngredients: ['dragonfruit'] });

    expect(result.count).toBe(22);
  });
});

describe('menu service — text query', () => {
  it('matches names case-insensitively', () => {
    const result = service.listMenu({ query: 'BIRYANI' });

    expect(idsOf(result.items)).toEqual(['chicken_biryani']);
  });

  it('matches descriptions', () => {
    const result = service.listMenu({ query: 'cardamom' });

    expect(idsOf(result.items)).toEqual([
      'gulab_jamun',
      'mishti_doi',
      'mango_lassi',
      'masala_chai',
    ]);
  });

  it('returns an empty list when nothing matches', () => {
    const result = service.listMenu({ query: 'sushi' });

    expect(result).toEqual({ items: [], count: 0, truncated: false });
  });
});

describe('menu service — limit and truncation', () => {
  it('applies the limit after filtering and reports truncation', () => {
    const result = service.listMenu({ limit: 3 });

    expect(result.count).toBe(3);
    expect(result.items).toHaveLength(3);
    expect(result.truncated).toBe(true);
    expect(idsOf(result.items)).toEqual([
      'beguni',
      'chicken_shashlik',
      'prawn_tempura',
    ]);
  });

  it('does not report truncation when the limit equals the match count', () => {
    const result = service.listMenu({ limit: 22 });

    expect(result.count).toBe(22);
    expect(result.truncated).toBe(false);
  });

  it('reports truncation one item below the match count', () => {
    const result = service.listMenu({ limit: 21 });

    expect(result.count).toBe(21);
    expect(result.truncated).toBe(true);
  });

  it('defaults the limit to the maximum result size', () => {
    expect(MAX_MENU_RESULTS).toBe(50);
    expect(service.listMenu().truncated).toBe(false);
  });
});

describe('menu service — combined filters', () => {
  it('combines category, vegetarian, and budget filters', () => {
    const result = service.listMenu({
      category: 'mains',
      vegetarian: true,
      maxPriceCents: 42000,
    });

    expect(idsOf(result.items)).toEqual([
      'palak_paneer',
      'paneer_butter_masala',
      'vegan_buddha_bowl',
    ]);
  });

  it('combines category and budget filters', () => {
    const result = service.listMenu({
      category: 'drinks',
      maxPriceCents: 8500,
    });

    expect(idsOf(result.items)).toEqual([
      'fresh_watermelon_juice',
      'lemon_iced_tea',
      'masala_chai',
    ]);
  });

  it('combines vegetarian and excluded-ingredient filters', () => {
    const result = service.listMenu({
      vegetarian: true,
      excludedIngredients: ['milk'],
    });

    expect(result.count).toBe(9);
    expect(result.items.every((item) => item.isVegetarian)).toBe(true);
  });

  it('returns an empty result when filters conflict', () => {
    const result = service.listMenu({ vegetarian: true, spicy: true });

    expect(result).toEqual({ items: [], count: 0, truncated: false });
  });

  it('returns an empty result for a narrow budget in one category', () => {
    const result = service.listMenu({
      category: 'mains',
      maxPriceCents: 10000,
    });

    expect(result).toEqual({ items: [], count: 0, truncated: false });
  });
});

describe('menu service — filter validation', () => {
  const invalidFilters: readonly [string, unknown][] = [
    ['unknown category', { category: 'sides' }],
    ['negative budget', { maxPriceCents: -1 }],
    ['fractional budget', { maxPriceCents: 12.5 }],
    ['budget above the bound', { maxPriceCents: 10_000_001 }],
    ['zero limit', { limit: 0 }],
    ['limit above the bound', { limit: 51 }],
    ['fractional limit', { limit: 2.5 }],
    ['blank query', { query: '   ' }],
    ['query above the bound', { query: 'a'.repeat(101) }],
    ['empty excluded ingredients', { excludedIngredients: [] }],
    ['blank excluded ingredient', { excludedIngredients: ['  '] }],
    ['duplicate excluded ingredients', { excludedIngredients: ['milk', 'milk'] }],
    ['case-duplicate excluded ingredients', { excludedIngredients: ['milk', 'MILK'] }],
    ['unknown field', { sortBy: 'price' }],
  ];

  it('rejects invalid filters with VALIDATION_ERROR', () => {
    for (const [label, filters] of invalidFilters) {
      const error = expectDomainError(() =>
        service.listMenu(filters as ListMenuOptions),
      );

      expect(error.code, label).toBe('VALIDATION_ERROR');
      expect(error.retryable, label).toBe(false);
      expect(error.safeMessage, label).toContain('Invalid menu filters');
    }
  });

  it('accepts an explicit undefined options argument', () => {
    expect(() => service.listMenu(undefined)).not.toThrow();
  });
});

describe('menu service — getMenuItem', () => {
  it('returns the authoritative item', () => {
    const item = service.getMenuItem('chicken_biryani');

    expect(item).toBe(MENU_ITEMS.find(({ id }) => id === 'chicken_biryani'));
    expect(item.priceCents).toBe(48000);
    expect(item.currency).toBe('BDT');
  });

  it('returns unavailable items when asked by ID', () => {
    expect(service.getMenuItem('mutton_kacchi').isAvailable).toBe(false);
  });

  it('throws MENU_ITEM_NOT_FOUND for an unknown ID', () => {
    const error = expectDomainError(() => service.getMenuItem('unknown_dish'));

    expect(error.code).toBe('MENU_ITEM_NOT_FOUND');
    expect(error.retryable).toBe(false);
    expect(error.safeMessage).toContain('unknown_dish');
  });

  it('throws VALIDATION_ERROR for a malformed ID', () => {
    for (const malformedId of ['', '   ', 'Chicken Biryani', 'chicken-biryani']) {
      const error = expectDomainError(() =>
        service.getMenuItem(malformedId),
      );

      expect(error.code, malformedId).toBe('VALIDATION_ERROR');
    }
  });
});

describe('menu service — getMenuItems', () => {
  it('returns items in the requested order', () => {
    const items = service.getMenuItems(['masala_chai', 'beguni']);

    expect(idsOf(items)).toEqual(['masala_chai', 'beguni']);
  });

  it('throws MENU_ITEM_NOT_FOUND when any ID is unknown', () => {
    const error = expectDomainError(() =>
      service.getMenuItems(['beguni', 'unknown_dish']),
    );

    expect(error.code).toBe('MENU_ITEM_NOT_FOUND');
    expect(error.safeMessage).toContain('unknown_dish');
  });

  it('rejects empty, duplicate, and oversized ID lists', () => {
    const invalidLists: readonly (readonly string[])[] = [
      [],
      ['beguni', 'beguni'],
      Array.from({ length: 51 }, () => 'beguni'),
    ];

    for (const ids of invalidLists) {
      const error = expectDomainError(() => service.getMenuItems(ids));

      expect(error.code).toBe('VALIDATION_ERROR');
    }
  });
});

describe('menu service — injected menu', () => {
  it('sorts an injected menu by category then name', () => {
    const menu: readonly MenuItem[] = [
      makeItem({ id: 'zebra_juice', name: 'Zebra Juice', category: 'drinks' }),
      makeItem({ id: 'apple_curry', name: 'Apple Curry', category: 'mains' }),
      makeItem({ id: 'apricot_curry', name: 'Apricot Curry', category: 'mains' }),
      makeItem({
        id: 'spicy_noodles',
        name: 'Spicy Noodles',
        category: 'mains',
        isSpicy: true,
        preferenceTags: ['spicy'],
        ingredients: ['wheat noodles', 'chilli'],
      }),
    ];

    const result = createMenuService(menu).listMenu({ category: 'mains' });

    expect(idsOf(result.items)).toEqual([
      'apple_curry',
      'apricot_curry',
      'spicy_noodles',
    ]);
  });

  it('does not mutate an injected menu', () => {
    const menu: readonly MenuItem[] = [
      makeItem({ id: 'zebra_soup', name: 'Zebra Soup', category: 'starters' }),
      makeItem({ id: 'apple_soup', name: 'Apple Soup', category: 'starters' }),
    ];
    const before = idsOf(menu);

    createMenuService(menu).listMenu();

    expect(idsOf(menu)).toEqual(before);
  });

  it('respects ingredient exclusion on an injected menu', () => {
    const menu: readonly MenuItem[] = [
      makeItem({
        id: 'peanut_noodles',
        name: 'Peanut Noodles',
        category: 'mains',
        ingredients: ['peanut butter', 'noodles'],
      }),
      makeItem({
        id: 'plain_noodles',
        name: 'Plain Noodles',
        category: 'mains',
        ingredients: ['noodles'],
      }),
    ];

    const result = createMenuService(menu).listMenu({
      excludedIngredients: ['peanut'],
    });

    expect(idsOf(result.items)).toEqual(['plain_noodles']);
  });
});
