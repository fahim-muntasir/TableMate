import { tool } from '@openai/agents';
import { z } from 'zod';
import type { MenuService } from '../../services/menu.service.js';
import {
  menuCategorySchema,
  menuItemIdSchema,
  type Allergen,
  type Currency,
  type DietaryTag,
  type MenuCategory,
  type MenuItem,
  type PreferenceTag,
} from '../../domain/types.js';
import type { Logger } from '../../logging/logger.js';
import { invalidToolInputFallback, runTool, type ToolResult } from './result.js';

/**
 * Menu tools are thin adapters: validate the model's arguments, call one menu
 * service method, and map the authoritative result to a stable envelope. No
 * filtering, pricing, or availability logic lives here.
 */

export interface MenuToolOptions {
  readonly menuService: MenuService;
  readonly logger?: Logger | undefined;
}

export interface MenuItemSummary {
  readonly menuItemId: string;
  readonly name: string;
  readonly description: string;
  readonly category: MenuCategory;
  /** Integer BDT minor units (poisha). 100 poisha = BDT 1. */
  readonly priceCents: number;
  readonly currency: Currency;
  readonly available: boolean;
  readonly stockQuantity: number;
  readonly dietaryTags: readonly DietaryTag[];
  readonly allergens: readonly Allergen[];
}

export interface MenuItemDetail extends MenuItemSummary {
  readonly isVegetarian: boolean;
  readonly isSpicy: boolean;
  readonly ingredients: readonly string[];
  readonly preferenceTags: readonly PreferenceTag[];
}

export interface MenuListData {
  readonly items: readonly MenuItemSummary[];
  readonly count: number;
  readonly truncated: boolean;
}

export interface FilterMenuData extends MenuListData {
  readonly appliedFilters: {
    readonly maxPriceCents: number | null;
    readonly spicy: boolean | null;
    readonly vegetarian: boolean | null;
    readonly excludedIngredients: readonly string[];
  };
}

export interface AvailabilityData {
  readonly menuItemId: string;
  readonly name: string;
  readonly available: boolean;
  /** Integer BDT minor units (poisha). 100 poisha = BDT 1. */
  readonly priceCents: number;
  readonly currency: Currency;
  readonly stockQuantity: number;
}

export const getMenuParameters = z.strictObject({
  category: menuCategorySchema.optional(),
});

const menuItemIdParameters = z.strictObject({
  menuItemId: menuItemIdSchema,
});

export const getMenuItemParameters = menuItemIdParameters;

/** Matches the service's hard bound so a malformed budget fails before lookup. */
const MAX_FILTER_PRICE_CENTS = 10_000_000;

export const filterMenuParameters = z.strictObject({
  /** Maximum price per item, in BDT minor units (poisha). */
  maxPriceCents: z
    .number()
    .int()
    .nonnegative()
    .max(MAX_FILTER_PRICE_CENTS)
    .optional(),
  /** `true` for spicy dishes only; `false` for non-spicy only. */
  spicy: z.boolean().optional(),
  /** `true` for vegetarian dishes only; `false` for non-vegetarian only. */
  vegetarian: z.boolean().optional(),
  /** Ingredient terms to avoid, such as "peanut" or "milk". */
  excludedIngredients: z
    .array(z.string().trim().min(1).max(80))
    .min(1)
    .max(20)
    .optional(),
});

export const checkAvailabilityParameters = menuItemIdParameters;

function toMenuItemSummary(item: MenuItem): MenuItemSummary {
  return {
    menuItemId: item.id,
    name: item.name,
    description: item.description,
    category: item.category,
    priceCents: item.priceCents,
    currency: item.currency,
    available: item.isAvailable,
    stockQuantity: item.stockQuantity,
    dietaryTags: [...item.dietaryTags],
    allergens: [...item.allergens],
  };
}

function toMenuItemDetail(item: MenuItem): MenuItemDetail {
  return {
    ...toMenuItemSummary(item),
    isVegetarian: item.isVegetarian,
    isSpicy: item.isSpicy,
    ingredients: [...item.ingredients],
    preferenceTags: [...item.preferenceTags],
  };
}

export function createMenuTools({ menuService, logger }: MenuToolOptions) {
  const getMenu = tool<
    typeof getMenuParameters,
    unknown,
    ToolResult<MenuListData>
  >({
    name: 'get_menu',
    description:
      'List the restaurant menu with authoritative BDT prices, categories, dietary tags, and allergen data. Use when the customer asks what the restaurant serves or wants to browse the menu. Optionally filter by category. Only currently available items are returned. Never state a price that this tool did not return.',
    parameters: getMenuParameters,
    errorFunction: invalidToolInputFallback,
    execute: (input) =>
      runTool('get_menu', logger, () => {
        const result = menuService.listMenu(
          input.category === undefined ? {} : { category: input.category },
        );

        return {
          items: result.items.map(toMenuItemSummary),
          count: result.count,
          truncated: result.truncated,
        };
      }),
  });

  const getMenuItem = tool<
    typeof getMenuItemParameters,
    unknown,
    ToolResult<{ readonly item: MenuItemDetail }>
  >({
    name: 'get_menu_item',
    description:
      'Get full authoritative details for one menu item by its stable menu item ID: price, ingredients, dietary tags, allergens, stock, and availability. Use when the customer asks about a specific dish. Do not guess an ID; use an ID returned by get_menu or filter_menu.',
    parameters: getMenuItemParameters,
    errorFunction: invalidToolInputFallback,
    execute: (input) =>
      runTool('get_menu_item', logger, () => ({
        item: toMenuItemDetail(menuService.getMenuItem(input.menuItemId)),
      })),
  });

  const filterMenu = tool<
    typeof filterMenuParameters,
    unknown,
    ToolResult<FilterMenuData>
  >({
    name: 'filter_menu',
    description:
      'Find available menu items that match a maximum price per item, spicy preference, vegetarian preference, or excluded ingredients. Filtering is performed by the backend; do not filter or invent results yourself. Budget is in BDT minor units (poisha): multiply taka by 100, so BDT 400 is 40000. Omit a filter to leave it unapplied.',
    parameters: filterMenuParameters,
    errorFunction: invalidToolInputFallback,
    execute: (input) =>
      runTool('filter_menu', logger, () => {
        const result = menuService.listMenu({
          availableOnly: true,
          maxPriceCents: input.maxPriceCents,
          spicy: input.spicy,
          vegetarian: input.vegetarian,
          excludedIngredients: input.excludedIngredients,
        });

        return {
          items: result.items.map(toMenuItemSummary),
          count: result.count,
          truncated: result.truncated,
          appliedFilters: {
            maxPriceCents: input.maxPriceCents ?? null,
            spicy: input.spicy ?? null,
            vegetarian: input.vegetarian ?? null,
            excludedIngredients: [...(input.excludedIngredients ?? [])],
          },
        };
      }),
  });

  const checkAvailability = tool<
    typeof checkAvailabilityParameters,
    unknown,
    ToolResult<AvailabilityData>
  >({
    name: 'check_availability',
    description:
      'Check the current availability and authoritative price of one menu item by its stable menu item ID. Use before promising that an item can be ordered. The stock and price come from the backend; never guess or reuse a price from memory.',
    parameters: checkAvailabilityParameters,
    errorFunction: invalidToolInputFallback,
    execute: (input) =>
      runTool('check_availability', logger, () => {
        const item = menuService.getMenuItem(input.menuItemId);

        return {
          menuItemId: item.id,
          name: item.name,
          available: item.isAvailable,
          priceCents: item.priceCents,
          currency: item.currency,
          stockQuantity: item.stockQuantity,
        };
      }),
  });

  return { getMenu, getMenuItem, filterMenu, checkAvailability } as const;
}

export type MenuToolSet = ReturnType<typeof createMenuTools>;
