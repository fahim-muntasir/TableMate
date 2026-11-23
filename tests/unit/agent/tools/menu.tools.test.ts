import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  checkAvailabilityParameters,
  createMenuTools,
  filterMenuParameters,
  getMenuItemParameters,
  getMenuParameters,
  type FilterMenuData,
  type MenuItemDetail,
  type MenuItemSummary,
  type MenuListData,
  type AvailabilityData,
} from '../../../../src/agent/tools/menu.tools.js';
import type { ToolResult } from '../../../../src/agent/tools/result.js';
import { MENU_ITEMS } from '../../../../src/data/menu.js';
import { createMenuService } from '../../../../src/services/menu.service.js';

/**
 * Exercise strict tool schemas and the registered execute callbacks without a
 * live model. The agent-loop behavior is covered in integration tests.
 */

const menuService = createMenuService();
const tools = createMenuTools({ menuService });
const schemas = new Map<unknown, z.ZodType>([
  [tools.get_menu, getMenuParameters],
  [tools.get_menu_item, getMenuItemParameters],
  [tools.filter_menu, filterMenuParameters],
  [tools.check_availability, checkAvailabilityParameters],
]);

type ExecutableTool = {
  execute(input: never, options: { toolCallId: string; messages: unknown[]; context: Record<string, never> }): unknown;
};

async function invoke(
  tool: unknown,
  args: unknown,
): Promise<ToolResult<unknown>> {
  const schema = schemas.get(tool);
  if (schema === undefined) throw new Error('Unknown registered tool in test');
  const parsed = schema.safeParse(args);
  if (!parsed.success) {
    return { ok: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid tool input', retryable: false } };
  }
  const executable = tool as ExecutableTool;
  return await executable.execute(parsed.data as never, {
    toolCallId: 'test_tool_call',
    messages: [],
    context: {},
  }) as ToolResult<unknown>;
}

function expectSuccess<T>(result: ToolResult<unknown>): T {
  expect(result.ok).toBe(true);

  if (!result.ok) {
    throw new Error(`Expected success, received ${result.error.code}`);
  }

  return result.data as T;
}

function expectFailure(
  result: ToolResult<unknown>,
  code: string,
): { code: string; message: string; retryable: boolean } {
  expect(result.ok).toBe(false);

  if (result.ok) {
    throw new Error('Expected a tool error envelope');
  }

  expect(result.error.code).toBe(code);
  expect(result.error.message.length).toBeGreaterThan(0);
  expect(result.error.message).not.toMatch(/[A-Za-z]:\\|\/src\/|node_modules/);

  return result.error;
}

function authoritativeItem(menuItemId: string) {
  const item = MENU_ITEMS.find((candidate) => candidate.id === menuItemId);

  if (item === undefined) {
    throw new Error(`Fixture menu item ${menuItemId} is missing`);
  }

  return item;
}

function expectAuthoritativeSummary(summary: MenuItemSummary): void {
  const item = authoritativeItem(summary.menuItemId);

  expect(summary.name).toBe(item.name);
  expect(summary.description).toBe(item.description);
  expect(summary.category).toBe(item.category);
  expect(summary.priceCents).toBe(item.priceCents);
  expect(summary.currency).toBe(item.currency);
  expect(summary.available).toBe(item.isAvailable);
  expect(summary.stockQuantity).toBe(item.stockQuantity);
  expect(summary.dietaryTags).toEqual([...item.dietaryTags]);
  expect(summary.allergens).toEqual([...item.allergens]);
}

describe('menu tool definitions', () => {
  it('exposes the four stable tool names', () => {
    expect(Object.keys(tools).sort()).toEqual([
      'check_availability', 'filter_menu', 'get_menu', 'get_menu_item',
    ]);
  });

  it('uses strict schemas and non-empty descriptions', () => {
    for (const definition of [
      tools.get_menu,
      tools.get_menu_item,
      tools.filter_menu,
      tools.check_availability,
    ]) {
      expect(definition.strict).toBe(true);
      expect(definition.inputSchema).toBeDefined();
      expect(String(definition.description).trim().length).toBeGreaterThan(40);
    }
  });

  it('tells the model that prices and availability are authoritative', () => {
    expect(tools.get_menu.description).toMatch(/authoritative/i);
    expect(tools.get_menu.description).toMatch(/never state a price/i);
    expect(tools.filter_menu.description).toMatch(/backend/i);
    expect(tools.check_availability.description).toMatch(/never guess/i);
  });

  it('rejects a model-supplied session ID on every tool', async () => {
    expectFailure(
      await invoke(tools.get_menu, { sessionId: 'ses_1' }),
      'VALIDATION_ERROR',
    );
    expectFailure(
      await invoke(tools.get_menu_item, {
        menuItemId: 'palak_paneer',
        sessionId: 'ses_1',
      }),
      'VALIDATION_ERROR',
    );
    expectFailure(
      await invoke(tools.filter_menu, { sessionId: 'ses_1' }),
      'VALIDATION_ERROR',
    );
    expectFailure(
      await invoke(tools.check_availability, {
        menuItemId: 'palak_paneer',
        sessionId: 'ses_1',
      }),
      'VALIDATION_ERROR',
    );
  });

  it('rejects model-supplied price or availability overrides', async () => {
    expectFailure(
      await invoke(tools.get_menu_item, {
        menuItemId: 'palak_paneer',
        priceCents: 1,
      }),
      'VALIDATION_ERROR',
    );
    expectFailure(
      await invoke(tools.filter_menu, { priceCents: 1 }),
      'VALIDATION_ERROR',
    );
    expectFailure(
      await invoke(tools.check_availability, {
        menuItemId: 'palak_paneer',
        available: true,
      }),
      'VALIDATION_ERROR',
    );
  });
});

describe('get_menu', () => {
  it('returns every available item by default', async () => {
    const data = expectSuccess<MenuListData>(await invoke(tools.get_menu, {}));

    expect(data.count).toBe(22);
    expect(data.items).toHaveLength(22);
    expect(data.truncated).toBe(false);
    expect(data.items.map((item) => item.menuItemId)).not.toContain(
      'mutton_kacchi',
    );
  });

  it('returns authoritative prices and metadata for every item', async () => {
    const data = expectSuccess<MenuListData>(await invoke(tools.get_menu, {}));

    for (const item of data.items) {
      expectAuthoritativeSummary(item);
    }
  });

  it('filters by category', async () => {
    const data = expectSuccess<MenuListData>(
      await invoke(tools.get_menu, { category: 'desserts' }),
    );

    expect(data.count).toBe(4);
    expect(data.items.every((item) => item.category === 'desserts')).toBe(true);
    expect(data.items.map((item) => item.menuItemId)).toEqual([
      'chocolate_brownie',
      'fruit_platter',
      'gulab_jamun',
      'mishti_doi',
    ]);
  });

  it('hides the out-of-stock item', async () => {
    const data = expectSuccess<MenuListData>(
      await invoke(tools.get_menu, { category: 'mains' }),
    );

    expect(data.count).toBe(10);
    expect(data.items.map((item) => item.menuItemId)).not.toContain(
      'mutton_kacchi',
    );
  });

  it('rejects an unknown category', async () => {
    const error = expectFailure(
      await invoke(tools.get_menu, { category: 'pizza' }),
      'VALIDATION_ERROR',
    );

    expect(error.retryable).toBe(false);
  });

  it('rejects unknown fields', async () => {
    expectFailure(
      await invoke(tools.get_menu, { query: 'biryani' }),
      'VALIDATION_ERROR',
    );
  });

  it('accepts an omitted category and rejects null', async () => {
    expectSuccess<MenuListData>(await invoke(tools.get_menu, {}));
    expectFailure(await invoke(tools.get_menu, { category: null }), 'VALIDATION_ERROR');
  });
});

describe('get_menu_item', () => {
  it('returns full details for a known item', async () => {
    const data = expectSuccess<{ item: MenuItemDetail }>(
      await invoke(tools.get_menu_item, { menuItemId: 'palak_paneer' }),
    );

    const item = authoritativeItem('palak_paneer');

    expect(data.item.menuItemId).toBe('palak_paneer');
    expect(data.item.name).toBe('Palak Paneer');
    expect(data.item.priceCents).toBe(38000);
    expect(data.item.currency).toBe('BDT');
    expect(data.item.isVegetarian).toBe(true);
    expect(data.item.isSpicy).toBe(false);
    expect(data.item.ingredients).toEqual([...item.ingredients]);
    expect(data.item.preferenceTags).toEqual([...item.preferenceTags]);
    expectAuthoritativeSummary(data.item);
  });

  it('returns details for an unavailable item without pretending it is orderable', async () => {
    const data = expectSuccess<{ item: MenuItemDetail }>(
      await invoke(tools.get_menu_item, { menuItemId: 'mutton_kacchi' }),
    );

    expect(data.item.available).toBe(false);
    expect(data.item.stockQuantity).toBe(0);
    expect(data.item.priceCents).toBe(68000);
  });

  it('returns MENU_ITEM_NOT_FOUND for an unknown slug', async () => {
    const error = expectFailure(
      await invoke(tools.get_menu_item, { menuItemId: 'not_a_dish' }),
      'MENU_ITEM_NOT_FOUND',
    );

    expect(error.retryable).toBe(false);
  });

  it('rejects a malformed menu item ID before lookup', async () => {
    expectFailure(
      await invoke(tools.get_menu_item, { menuItemId: 'Mutton Kacchi' }),
      'VALIDATION_ERROR',
    );
  });

  it('rejects an empty menu item ID', async () => {
    expectFailure(
      await invoke(tools.get_menu_item, { menuItemId: '   ' }),
      'VALIDATION_ERROR',
    );
  });

  it('rejects unknown fields', async () => {
    expectFailure(
      await invoke(tools.get_menu_item, {
        menuItemId: 'palak_paneer',
        quantity: 2,
      }),
      'VALIDATION_ERROR',
    );
  });
});

describe('filter_menu', () => {
  it('returns all available items when no filters are supplied', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, {}),
    );

    expect(data.count).toBe(22);
    expect(data.items).toHaveLength(22);
    expect(data.appliedFilters).toEqual({
      maxPriceCents: null,
      spicy: null,
      vegetarian: null,
      excludedIngredients: [],
    });
  });

  it('applies an inclusive maximum budget', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, { maxPriceCents: 10000 }),
    );

    expect(data.count).toBe(5);
    expect(data.items.every((item) => item.priceCents <= 10000)).toBe(true);
    expect(data.items.map((item) => item.menuItemId)).toContain('gulab_jamun');
  });

  it('excludes items just above the budget', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, { maxPriceCents: 9999 }),
    );

    expect(data.items.map((item) => item.menuItemId)).not.toContain(
      'gulab_jamun',
    );
    expect(data.count).toBe(4);
  });

  it('filters for spicy items only', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, { spicy: true }),
    );

    expect(data.count).toBe(5);
    expect(data.items.map((item) => item.menuItemId)).toEqual([
      'chicken_shashlik',
      'beef_bhuna',
      'beef_tehari',
      'chicken_biryani',
      'fish_curry',
    ]);
  });

  it('filters for non-spicy items only', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, { spicy: false }),
    );

    expect(data.count).toBe(17);
    expect(data.items.map((item) => item.menuItemId)).not.toContain(
      'beef_bhuna',
    );
  });

  it('filters for vegetarian items only', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, { vegetarian: true }),
    );

    expect(data.count).toBe(13);
    expect(
      data.items.every((item) => item.dietaryTags.includes('vegetarian')),
    ).toBe(true);
  });

  it('filters for non-vegetarian items only', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, { vegetarian: false }),
    );

    expect(data.count).toBe(9);
    expect(
      data.items.every((item) => !item.dietaryTags.includes('vegetarian')),
    ).toBe(true);
  });

  it('excludes items whose ingredients contain a term', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, { excludedIngredients: ['milk'] }),
    );

    expect(data.count).toBe(18);
    expect(data.items.map((item) => item.menuItemId)).not.toContain(
      'masala_chai',
    );
    expect(data.items.map((item) => item.menuItemId)).not.toContain(
      'gulab_jamun',
    );
  });

  it('matches excluded ingredients case-insensitively and as substrings', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, { excludedIngredients: ['  MILK  '] }),
    );

    expect(data.count).toBe(18);
    expect(data.appliedFilters.excludedIngredients).toEqual(['MILK']);
    expect(data.items.map((item) => item.menuItemId)).not.toContain(
      'gulab_jamun',
    );
  });

  it('combines budget, vegetarian, and excluded-ingredient filters', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, {
        vegetarian: true,
        maxPriceCents: 20000,
        excludedIngredients: ['milk'],
      }),
    );

    expect(data.items.map((item) => item.menuItemId)).toEqual([
      'beguni',
      'vegetable_samosa',
      'chocolate_brownie',
      'fruit_platter',
      'fresh_watermelon_juice',
      'lemon_iced_tea',
    ]);
  });

  it('returns an empty successful list when nothing matches', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, { vegetarian: true, spicy: true }),
    );

    expect(data.count).toBe(0);
    expect(data.items).toEqual([]);
    expect(data.truncated).toBe(false);
  });

  it('reports applied filters using parsed values', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, {
        maxPriceCents: 30000,
        spicy: false,
        vegetarian: true,
        excludedIngredients: ['peanut'],
      }),
    );

    expect(data.appliedFilters).toEqual({
      maxPriceCents: 30000,
      spicy: false,
      vegetarian: true,
      excludedIngredients: ['peanut'],
    });
  });

  it('accepts a zero budget and returns an empty successful list', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, { maxPriceCents: 0 }),
    );

    expect(data.count).toBe(0);
    expect(data.items).toEqual([]);
    expect(data.appliedFilters.maxPriceCents).toBe(0);
  });

  it('accepts the maximum supported budget', async () => {
    const data = expectSuccess<FilterMenuData>(
      await invoke(tools.filter_menu, { maxPriceCents: 10_000_000 }),
    );

    expect(data.count).toBe(22);
  });

  it('rejects a negative budget', async () => {
    expectFailure(
      await invoke(tools.filter_menu, { maxPriceCents: -1 }),
      'VALIDATION_ERROR',
    );
  });

  it('rejects a budget supplied as a string', async () => {
    expectFailure(
      await invoke(tools.filter_menu, { maxPriceCents: '10000' }),
      'VALIDATION_ERROR',
    );
  });

  it('rejects a fractional budget', async () => {
    expectFailure(
      await invoke(tools.filter_menu, { maxPriceCents: 100.5 }),
      'VALIDATION_ERROR',
    );
  });

  it('rejects a budget above the supported bound', async () => {
    expectFailure(
      await invoke(tools.filter_menu, { maxPriceCents: 10_000_001 }),
      'VALIDATION_ERROR',
    );
  });

  it('rejects an empty excluded-ingredient list', async () => {
    expectFailure(
      await invoke(tools.filter_menu, { excludedIngredients: [] }),
      'VALIDATION_ERROR',
    );
  });

  it('rejects an over-long excluded ingredient', async () => {
    expectFailure(
      await invoke(tools.filter_menu, { excludedIngredients: ['x'.repeat(81)] }),
      'VALIDATION_ERROR',
    );
  });

  it('rejects too many excluded ingredients', async () => {
    const excludedIngredients = Array.from(
      { length: 21 },
      (_, index) => `term_${index}`,
    );

    expectFailure(
      await invoke(tools.filter_menu, { excludedIngredients }),
      'VALIDATION_ERROR',
    );
  });

  it('rejects duplicate excluded ingredients after normalization', async () => {
    expectFailure(
      await invoke(tools.filter_menu, {
        excludedIngredients: ['milk', ' MILK '],
      }),
      'VALIDATION_ERROR',
    );
  });

  it('rejects unknown fields', async () => {
    expectFailure(
      await invoke(tools.filter_menu, { category: 'mains' }),
      'VALIDATION_ERROR',
    );
  });
});

describe('check_availability', () => {
  it('returns authoritative availability and price for an available item', async () => {
    const data = expectSuccess<AvailabilityData>(
      await invoke(tools.check_availability, { menuItemId: 'chicken_biryani' }),
    );

    const item = authoritativeItem('chicken_biryani');

    expect(data.menuItemId).toBe('chicken_biryani');
    expect(data.name).toBe(item.name);
    expect(data.available).toBe(true);
    expect(data.priceCents).toBe(item.priceCents);
    expect(data.currency).toBe('BDT');
    expect(data.stockQuantity).toBe(item.stockQuantity);
  });

  it('reports an out-of-stock item as a successful check', async () => {
    const data = expectSuccess<AvailabilityData>(
      await invoke(tools.check_availability, { menuItemId: 'mutton_kacchi' }),
    );

    expect(data.available).toBe(false);
    expect(data.stockQuantity).toBe(0);
    expect(data.priceCents).toBe(68000);
  });

  it('returns MENU_ITEM_NOT_FOUND for an unknown slug', async () => {
    const error = expectFailure(
      await invoke(tools.check_availability, { menuItemId: 'not_a_dish' }),
      'MENU_ITEM_NOT_FOUND',
    );

    expect(error.retryable).toBe(false);
  });

  it('rejects a malformed menu item ID', async () => {
    expectFailure(
      await invoke(tools.check_availability, { menuItemId: 'Mutton Kacchi' }),
      'VALIDATION_ERROR',
    );
  });

  it('rejects unknown fields', async () => {
    expectFailure(
      await invoke(tools.check_availability, {
        menuItemId: 'chicken_biryani',
        quantity: 1,
      }),
      'VALIDATION_ERROR',
    );
  });
});

describe('exported parameter schemas', () => {
  it('stay strict and reject unknown fields directly', () => {
    expect(getMenuParameters.safeParse({ extra: true }).success).toBe(false);
    expect(getMenuItemParameters.safeParse({}).success).toBe(false);
    expect(
      filterMenuParameters.safeParse({ maxPriceCents: -1 }).success,
    ).toBe(false);
    expect(checkAvailabilityParameters.safeParse({}).success).toBe(false);
  });
});
