import { z } from 'zod';

/** Mirrors the menu contract in the backend domain without importing it. */
export const CURRENCY = 'BDT' as const;
export const currencySchema = z.literal(CURRENCY);
export type Currency = z.infer<typeof currencySchema>;

export const MENU_CATEGORIES = [
  'starters',
  'mains',
  'desserts',
  'drinks',
] as const;
export const menuCategorySchema = z.enum(MENU_CATEGORIES);
export type MenuCategory = z.infer<typeof menuCategorySchema>;

export const DIETARY_TAGS = [
  'vegetarian',
  'vegan',
  'gluten_free',
  'dairy_free',
  'nut_free',
  'halal',
] as const;
export const dietaryTagSchema = z.enum(DIETARY_TAGS);
export type DietaryTag = z.infer<typeof dietaryTagSchema>;

export const ALLERGENS = [
  'gluten',
  'milk',
  'egg',
  'peanut',
  'tree_nut',
  'soy',
  'fish',
  'shellfish',
  'sesame',
] as const;
export const allergenSchema = z.enum(ALLERGENS);
export type Allergen = z.infer<typeof allergenSchema>;

export const PREFERENCE_TAGS = [
  'spicy',
  'sweet',
  'light',
  'rich',
  'high_protein',
] as const;
export const preferenceTagSchema = z.enum(PREFERENCE_TAGS);
export type PreferenceTag = z.infer<typeof preferenceTagSchema>;

export const menuItemIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:_[a-z0-9]+)*$/, {
    error: 'must be a lowercase slug such as margherita_pizza',
  });

const text = (max: number) => z.string().trim().min(1).max(max);

/**
 * Public menu item projection. Prices stay in integer BDT minor units and
 * `stockQuantity` is deliberately omitted: customers only need availability.
 */
export const menuItemDtoSchema = z.strictObject({
  id: menuItemIdSchema,
  name: text(80),
  description: text(300),
  category: menuCategorySchema,
  priceCents: z.number().int().nonnegative().max(10_000_000),
  currency: currencySchema,
  isAvailable: z.boolean(),
  isVegetarian: z.boolean(),
  isSpicy: z.boolean(),
  ingredients: z.array(text(80)).min(1).max(30).readonly(),
  dietaryTags: z.array(dietaryTagSchema).max(DIETARY_TAGS.length).readonly(),
  allergens: z.array(allergenSchema).max(ALLERGENS.length).readonly(),
  preferenceTags: z.array(preferenceTagSchema).max(PREFERENCE_TAGS.length).readonly(),
});
export type MenuItemDto = z.infer<typeof menuItemDtoSchema>;

export const menuListDataSchema = z.strictObject({
  items: z.array(menuItemDtoSchema).readonly(),
  count: z.number().int().nonnegative().max(1_000),
  truncated: z.boolean(),
});
export type MenuListData = z.infer<typeof menuListDataSchema>;

export const menuItemParamsSchema = z.strictObject({
  itemId: menuItemIdSchema,
});
export type MenuItemParams = z.infer<typeof menuItemParamsSchema>;
