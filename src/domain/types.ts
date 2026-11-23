import { z } from 'zod';

/**
 * Domain schemas are the single source of truth for these types. Keeping the
 * schemas and inferred types together avoids a hand-written type drifting from
 * its runtime validator.
 */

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

const nonNegativeInt = (max: number) =>
  z.number().int().nonnegative().max(max);

const uniqueValues = <T>(values: readonly T[]): boolean =>
  new Set(values).size === values.length;

const prefixedUuid = (prefix: string) =>
  z
    .string()
    .regex(
      new RegExp(
        `^${prefix}_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`,
      ),
      { error: `must be ${prefix}_ followed by a lowercase UUID` },
    );

const draftIdSchema = prefixedUuid('draft');
const orderIdSchema = prefixedUuid('ord');
const sessionIdSchema = prefixedUuid('sess');

export const menuItemSchema = z
  .object({
    id: menuItemIdSchema,
    name: text(80),
    description: text(300),
    category: menuCategorySchema,
    /** Integer BDT minor units (poisha). 100 poisha = BDT 1. */
    priceCents: nonNegativeInt(10_000_000),
    currency: currencySchema,
    isAvailable: z.boolean(),
    isVegetarian: z.boolean(),
    isSpicy: z.boolean(),
    ingredients: z
      .array(text(80))
      .min(1)
      .max(30)
      .readonly()
      .refine(uniqueValues, { error: 'must not contain duplicates' }),
    dietaryTags: z
      .array(dietaryTagSchema)
      .max(DIETARY_TAGS.length)
      .readonly()
      .refine(uniqueValues, { error: 'must not contain duplicates' }),
    allergens: z
      .array(allergenSchema)
      .max(ALLERGENS.length)
      .readonly()
      .refine(uniqueValues, { error: 'must not contain duplicates' }),
    preferenceTags: z
      .array(preferenceTagSchema)
      .max(PREFERENCE_TAGS.length)
      .readonly()
      .refine(uniqueValues, { error: 'must not contain duplicates' }),
    stockQuantity: nonNegativeInt(10_000),
  })
  .strict()
  .superRefine((item, ctx) => {
    if (item.isAvailable !== (item.stockQuantity > 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['isAvailable'],
        message: 'must match stockQuantity > 0',
      });
    }

    if (item.isVegetarian !== item.dietaryTags.includes('vegetarian')) {
      ctx.addIssue({
        code: 'custom',
        path: ['isVegetarian'],
        message: "must match the 'vegetarian' dietary tag",
      });
    }

    if (item.isSpicy !== item.preferenceTags.includes('spicy')) {
      ctx.addIssue({
        code: 'custom',
        path: ['isSpicy'],
        message: "must match the 'spicy' preference tag",
      });
    }

    if (
      item.dietaryTags.includes('vegan') &&
      !item.dietaryTags.includes('vegetarian')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['dietaryTags'],
        message: "vegan items must also be tagged 'vegetarian'",
      });
    }
  });
export type MenuItem = z.infer<typeof menuItemSchema>;

export const menuSchema = z
  .array(menuItemSchema)
  .min(1)
  .superRefine((items, ctx) => {
    const seen = new Set<string>();

    items.forEach((item, index) => {
      if (seen.has(item.id)) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'id'],
          message: `duplicate menu item id: ${item.id}`,
        });
      }
      seen.add(item.id);
    });
  });
export type Menu = z.infer<typeof menuSchema>;

export const dietaryPreferencesSchema = z
  .object({
    requiredTags: z
      .array(dietaryTagSchema)
      .max(DIETARY_TAGS.length)
      .readonly()
      .refine(uniqueValues, { error: 'must not contain duplicates' }),
    excludedAllergens: z
      .array(allergenSchema)
      .max(ALLERGENS.length)
      .readonly()
      .refine(uniqueValues, { error: 'must not contain duplicates' }),
  })
  .strict();
export type DietaryPreferences = z.infer<typeof dietaryPreferencesSchema>;

export const customerPreferencesSchema = z
  .object({
    dietary: dietaryPreferencesSchema,
    preferredTags: z
      .array(preferenceTagSchema)
      .max(PREFERENCE_TAGS.length)
      .readonly()
      .refine(uniqueValues, { error: 'must not contain duplicates' }),
    /** Maximum price per item, in BDT minor units (poisha). */
    maxPriceCents: nonNegativeInt(10_000_000).optional(),
    category: menuCategorySchema.optional(),
  })
  .strict();
export type CustomerPreferences = z.infer<typeof customerPreferencesSchema>;

export const cartLineSchema = z
  .object({
    menuItemId: menuItemIdSchema,
    quantity: z.number().int().min(1).max(20),
  })
  .strict();
export type CartLine = z.infer<typeof cartLineSchema>;

export const cartViewLineSchema = z
  .object({
    menuItemId: menuItemIdSchema,
    name: text(80),
    quantity: z.number().int().min(1).max(20),
    unitPriceCents: nonNegativeInt(10_000_000),
    lineTotalCents: nonNegativeInt(200_000_000),
    available: z.boolean(),
  })
  .strict()
  .superRefine((line, ctx) => {
    if (line.lineTotalCents !== line.unitPriceCents * line.quantity) {
      ctx.addIssue({
        code: 'custom',
        path: ['lineTotalCents'],
        message: 'must equal unitPriceCents * quantity',
      });
    }
  });
export type CartViewLine = z.infer<typeof cartViewLineSchema>;

export const cartViewSchema = z
  .object({
    lines: z.array(cartViewLineSchema).max(20).readonly(),
    itemCount: nonNegativeInt(50),
    subtotalCents: nonNegativeInt(200_000_000),
    totalCents: nonNegativeInt(200_000_000),
    currency: currencySchema,
  })
  .strict()
  .superRefine((cart, ctx) => {
    const itemCount = cart.lines.reduce(
      (sum, line) => sum + line.quantity,
      0,
    );
    const subtotalCents = cart.lines.reduce(
      (sum, line) => sum + line.lineTotalCents,
      0,
    );

    if (cart.itemCount !== itemCount) {
      ctx.addIssue({
        code: 'custom',
        path: ['itemCount'],
        message: 'must equal the sum of line quantities',
      });
    }

    if (cart.subtotalCents !== subtotalCents) {
      ctx.addIssue({
        code: 'custom',
        path: ['subtotalCents'],
        message: 'must equal the sum of line totals',
      });
    }

    if (cart.totalCents !== cart.subtotalCents) {
      ctx.addIssue({
        code: 'custom',
        path: ['totalCents'],
        message: 'must equal subtotalCents in the MVP',
      });
    }
  });
export type CartView = z.infer<typeof cartViewSchema>;

export const orderLineSchema = z
  .object({
    menuItemId: menuItemIdSchema,
    name: text(80),
    unitPriceCents: nonNegativeInt(10_000_000),
    quantity: z.number().int().min(1).max(20),
    lineTotalCents: nonNegativeInt(200_000_000),
  })
  .strict()
  .superRefine((line, ctx) => {
    if (line.lineTotalCents !== line.unitPriceCents * line.quantity) {
      ctx.addIssue({
        code: 'custom',
        path: ['lineTotalCents'],
        message: 'must equal unitPriceCents * quantity',
      });
    }
  });
export type OrderLine = z.infer<typeof orderLineSchema>;

export const DRAFT_STATUSES = ['open', 'placed', 'stale'] as const;
export const draftStatusSchema = z.enum(DRAFT_STATUSES);
export type DraftStatus = z.infer<typeof draftStatusSchema>;

export const orderDraftSchema = z
  .object({
    draftId: draftIdSchema,
    sessionId: sessionIdSchema,
    version: z.number().int().min(1),
    status: draftStatusSchema,
    lines: z.array(orderLineSchema).min(1).max(20).readonly(),
    itemCount: nonNegativeInt(50),
    subtotalCents: nonNegativeInt(200_000_000),
    totalCents: nonNegativeInt(200_000_000),
    currency: currencySchema,
    cartFingerprint: text(128),
    createdAt: z.iso.datetime(),
  })
  .strict()
  .superRefine((draft, ctx) => {
    const itemCount = draft.lines.reduce(
      (sum, line) => sum + line.quantity,
      0,
    );
    const subtotalCents = draft.lines.reduce(
      (sum, line) => sum + line.lineTotalCents,
      0,
    );

    if (draft.itemCount !== itemCount) {
      ctx.addIssue({
        code: 'custom',
        path: ['itemCount'],
        message: 'must equal the sum of line quantities',
      });
    }

    if (draft.subtotalCents !== subtotalCents) {
      ctx.addIssue({
        code: 'custom',
        path: ['subtotalCents'],
        message: 'must equal the sum of line totals',
      });
    }

    if (draft.totalCents !== draft.subtotalCents) {
      ctx.addIssue({
        code: 'custom',
        path: ['totalCents'],
        message: 'must equal subtotalCents in the MVP',
      });
    }
  });
export type OrderDraft = z.infer<typeof orderDraftSchema>;

export const ORDER_STATUSES = ['placed'] as const;
export const orderStatusSchema = z.enum(ORDER_STATUSES);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const orderSchema = z
  .object({
    orderId: orderIdSchema,
    sessionId: sessionIdSchema,
    draftId: draftIdSchema,
    draftVersion: z.number().int().min(1),
    status: orderStatusSchema,
    lines: z.array(orderLineSchema).min(1).max(20).readonly(),
    itemCount: nonNegativeInt(50),
    totalCents: nonNegativeInt(200_000_000),
    currency: currencySchema,
    placedAt: z.iso.datetime(),
    idempotencyKey: text(128),
  })
  .strict()
  .superRefine((order, ctx) => {
    const itemCount = order.lines.reduce(
      (sum, line) => sum + line.quantity,
      0,
    );
    const totalCents = order.lines.reduce(
      (sum, line) => sum + line.lineTotalCents,
      0,
    );

    if (order.itemCount !== itemCount) {
      ctx.addIssue({
        code: 'custom',
        path: ['itemCount'],
        message: 'must equal the sum of line quantities',
      });
    }

    if (order.totalCents !== totalCents) {
      ctx.addIssue({
        code: 'custom',
        path: ['totalCents'],
        message: 'must equal the sum of line totals',
      });
    }
  });
export type Order = z.infer<typeof orderSchema>;
