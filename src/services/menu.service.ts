import { z } from 'zod';
import { MENU_ITEMS } from '../data/menu.js';
import { menuItemNotFound, validationError } from '../domain/errors.js';
import {
  MENU_CATEGORIES,
  menuCategorySchema,
  menuItemIdSchema,
  type MenuCategory,
  type MenuItem,
} from '../domain/types.js';

/**
 * Deterministic menu reads. Every filter is applied here, in application code,
 * so the agent can never invent menu contents, prices, or availability.
 */

export const MAX_MENU_RESULTS = 50;

const MAX_PRICE_CENTS = 10_000_000;
const MAX_QUERY_LENGTH = 100;
const MAX_EXCLUDED_INGREDIENTS = 20;
const MAX_ISSUE_LENGTH = 200;

const isUnique = (values: readonly string[]): boolean =>
  new Set(values).size === values.length;

const normalizeTerm = (value: string): string =>
  value.trim().toLowerCase().replace(/\s+/g, ' ');

const excludedIngredientSchema = z.string().trim().min(1).max(80);

export const listMenuOptionsSchema = z.strictObject({
  category: menuCategorySchema.optional(),
  /**
   * Defaults to `true` in `listMenu`, matching the `list_menu` tool contract:
   * out-of-stock items are hidden unless the caller asks for the full menu.
   */
  availableOnly: z.boolean().optional(),
  /** Maximum price per item, in BDT minor units (poisha). Inclusive. */
  maxPriceCents: z.number().int().min(0).max(MAX_PRICE_CENTS).optional(),
  /** `true` keeps only spicy items; `false` keeps only non-spicy items. */
  spicy: z.boolean().optional(),
  /** `true` keeps only vegetarian items; `false` keeps only non-vegetarian. */
  vegetarian: z.boolean().optional(),
  /**
   * Ingredient terms to exclude, matched case-insensitively against each item's
   * ingredient list. A term matches a substring, so "milk" also excludes
   * "milk powder".
   */
  excludedIngredients: z
    .array(excludedIngredientSchema)
    .min(1)
    .max(MAX_EXCLUDED_INGREDIENTS)
    .readonly()
    .refine((values) => isUnique(values.map(normalizeTerm)), {
      error: 'must not contain duplicates',
    })
    .optional(),
  /** Case-insensitive substring match over name and description. */
  query: z.string().trim().min(1).max(MAX_QUERY_LENGTH).optional(),
  /** Applied after filtering. `truncated` reports whether more items matched. */
  limit: z.number().int().min(1).max(MAX_MENU_RESULTS).optional(),
});
export type ListMenuOptions = z.infer<typeof listMenuOptionsSchema>;

export interface MenuListResult {
  /** Matching items, ordered by category then name. */
  readonly items: readonly MenuItem[];
  /** Number of items in `items`; never more than `limit`. */
  readonly count: number;
  /** `true` when more items matched than were returned. */
  readonly truncated: boolean;
}

export interface MenuService {
  listMenu(options?: ListMenuOptions): MenuListResult;
  /** Throws `MENU_ITEM_NOT_FOUND` for an unknown ID and `VALIDATION_ERROR` for a malformed one. */
  getMenuItem(menuItemId: string): MenuItem;
  /** Returns items in the requested order, or throws if any ID is unknown. */
  getMenuItems(menuItemIds: readonly string[]): readonly MenuItem[];
}

const menuItemIdsSchema = z
  .array(menuItemIdSchema)
  .min(1)
  .max(MAX_MENU_RESULTS)
  .readonly()
  .refine(isUnique, { error: 'must not contain duplicates' });

const CATEGORY_RANK: ReadonlyMap<MenuCategory, number> = new Map(
  MENU_CATEGORIES.map((category, index) => [category, index]),
);

function describeIssue(error: z.ZodError): string {
  const issue = error.issues[0];

  if (issue === undefined) {
    return 'the input is not valid';
  }

  const path = issue.path.join('.');
  const description = path === '' ? issue.message : `${path}: ${issue.message}`;

  return description.slice(0, MAX_ISSUE_LENGTH);
}

function compareByCategoryThenName(left: MenuItem, right: MenuItem): number {
  const categoryDelta =
    (CATEGORY_RANK.get(left.category) ?? 0) -
    (CATEGORY_RANK.get(right.category) ?? 0);

  if (categoryDelta !== 0) {
    return categoryDelta;
  }

  // Plain code-unit comparison keeps ordering identical on every machine;
  // locale-aware collation could differ between environments.
  if (left.name !== right.name) {
    return left.name < right.name ? -1 : 1;
  }

  if (left.id === right.id) {
    return 0;
  }

  return left.id < right.id ? -1 : 1;
}

function hasExcludedIngredient(
  item: MenuItem,
  excludedTerms: readonly string[],
): boolean {
  if (excludedTerms.length === 0) {
    return false;
  }

  const ingredients = item.ingredients.map(normalizeTerm);

  return excludedTerms.some((term) =>
    ingredients.some((ingredient) => ingredient.includes(term)),
  );
}

function matchesQuery(item: MenuItem, query: string): boolean {
  const needle = normalizeTerm(query);

  return (
    normalizeTerm(item.name).includes(needle) ||
    normalizeTerm(item.description).includes(needle)
  );
}

export function createMenuService(
  menu: readonly MenuItem[] = MENU_ITEMS,
): MenuService {
  return {
    listMenu(options: ListMenuOptions = {}): MenuListResult {
      const parsed = listMenuOptionsSchema.safeParse(options);

      if (!parsed.success) {
        throw validationError(
          `Invalid menu filters: ${describeIssue(parsed.error)}`,
        );
      }

      const filters = parsed.data;
      const limit = filters.limit ?? MAX_MENU_RESULTS;
      const availableOnly = filters.availableOnly ?? true;
      const excludedTerms = (filters.excludedIngredients ?? []).map(
        normalizeTerm,
      );

      const matches = menu.filter((item) => {
        if (availableOnly && !item.isAvailable) {
          return false;
        }

        if (
          filters.category !== undefined &&
          item.category !== filters.category
        ) {
          return false;
        }

        if (
          filters.maxPriceCents !== undefined &&
          item.priceCents > filters.maxPriceCents
        ) {
          return false;
        }

        if (filters.spicy !== undefined && item.isSpicy !== filters.spicy) {
          return false;
        }

        if (
          filters.vegetarian !== undefined &&
          item.isVegetarian !== filters.vegetarian
        ) {
          return false;
        }

        if (hasExcludedIngredient(item, excludedTerms)) {
          return false;
        }

        if (filters.query !== undefined && !matchesQuery(item, filters.query)) {
          return false;
        }

        return true;
      });

      const ordered = [...matches].sort(compareByCategoryThenName);
      const items = ordered.slice(0, limit);

      return {
        items,
        count: items.length,
        truncated: ordered.length > items.length,
      };
    },

    getMenuItem(menuItemId: string): MenuItem {
      const parsedId = menuItemIdSchema.safeParse(menuItemId);

      if (!parsedId.success) {
        throw validationError(
          `Invalid menu item id: ${describeIssue(parsedId.error)}`,
        );
      }

      const item = menu.find((candidate) => candidate.id === parsedId.data);

      if (item === undefined) {
        throw menuItemNotFound(parsedId.data);
      }

      return item;
    },

    getMenuItems(menuItemIds: readonly string[]): readonly MenuItem[] {
      const parsedIds = menuItemIdsSchema.safeParse(menuItemIds);

      if (!parsedIds.success) {
        throw validationError(
          `Invalid menu item ids: ${describeIssue(parsedIds.error)}`,
        );
      }

      const itemsById = new Map(menu.map((item) => [item.id, item]));

      return parsedIds.data.map((menuItemId) => {
        const item = itemsById.get(menuItemId);

        if (item === undefined) {
          throw menuItemNotFound(menuItemId);
        }

        return item;
      });
    },
  };
}
