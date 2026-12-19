import { z } from 'zod';
import { cartDataSchema } from './cart.js';
import {
  ALLERGENS,
  DIETARY_TAGS,
  PREFERENCE_TAGS,
  allergenSchema,
  currencySchema,
  dietaryTagSchema,
  menuCategorySchema,
  menuItemIdSchema,
  preferenceTagSchema,
} from './menu.js';
import { orderDataSchema } from './orders.js';

export const PRESENTATION_MAX_BLOCKS = 8;
export const PRESENTATION_MAX_FOOD_CARDS = 12;
export const PRESENTATION_MAX_REPLY_CHOICES = 4;
export const REPLY_CHOICE_LABEL_MAX_LENGTH = 60;
export const REPLY_CHOICE_MESSAGE_MAX_LENGTH = 2_000;

const text = (max: number) => z.string().trim().min(1).max(max);

const nonNegativeInt = (max: number) =>
  z.number().int().nonnegative().max(max);

/**
 * Only same-origin, site-relative image paths are allowed. A backend cannot
 * point the browser at an external host, a protocol-relative URL, or a
 * javascript/data URI through a presentation block.
 */
const presentationImageSrcSchema = z
  .string()
  .min(1)
  .max(500)
  .refine(
    (value) => {
      if (
        !value.startsWith('/') ||
        value.startsWith('//') ||
        value.includes('\\') ||
        /[\u0000-\u001f\u007f\s]/.test(value)
      ) {
        return false;
      }

      const path = value.split(/[?#]/, 1)[0] ?? '';
      return !path.split('/').some((segment) => segment === '..');
    },
    { error: 'must be a site-relative path starting with /' },
  );

export const presentationImageSchema = z.strictObject({
  src: presentationImageSrcSchema,
  alt: text(160),
});
export type PresentationImage = z.infer<typeof presentationImageSchema>;

const foodCardShape = {
  menuItemId: menuItemIdSchema,
  name: text(80),
  description: text(300),
  priceCents: nonNegativeInt(10_000_000),
  currency: currencySchema,
  available: z.boolean(),
  isVegetarian: z.boolean(),
  isSpicy: z.boolean(),
  dietaryTags: z
    .array(dietaryTagSchema)
    .max(DIETARY_TAGS.length)
    .readonly(),
  allergens: z.array(allergenSchema).max(ALLERGENS.length).readonly(),
  /** Optional site-relative image. The UI falls back when absent or broken. */
  image: presentationImageSchema.nullable().optional(),
} as const;

export const foodCardDataSchema = z.strictObject(foodCardShape);
export type FoodCardData = z.infer<typeof foodCardDataSchema>;

export const foodDetailDataSchema = z.strictObject({
  ...foodCardShape,
  ingredients: z.array(text(80)).min(1).max(30).readonly(),
  preferenceTags: z
    .array(preferenceTagSchema)
    .max(PREFERENCE_TAGS.length)
    .readonly(),
});
export type FoodDetailData = z.infer<typeof foodDetailDataSchema>;

export const presentationTextBlockSchema = z.strictObject({
  type: z.literal('text'),
  text: text(2_000),
});
export type PresentationTextBlock = z.infer<
  typeof presentationTextBlockSchema
>;

export const presentationNoticeBlockSchema = z.strictObject({
  type: z.literal('notice'),
  tone: z.enum(['info', 'success', 'warning']),
  title: text(80).optional(),
  text: text(1_000),
});
export type PresentationNoticeBlock = z.infer<
  typeof presentationNoticeBlockSchema
>;

export const foodCardsBlockSchema = z.strictObject({
  type: z.literal('food_cards'),
  title: text(120),
  items: z
    .array(foodCardDataSchema)
    .min(1)
    .max(PRESENTATION_MAX_FOOD_CARDS)
    .readonly(),
  truncated: z.boolean(),
});
export type FoodCardsBlock = z.infer<typeof foodCardsBlockSchema>;

export const menuCollectionBlockSchema = z.strictObject({
  type: z.literal('menu_collection'),
  title: text(120),
  category: menuCategorySchema.nullable(),
  items: z
    .array(foodCardDataSchema)
    .min(1)
    .max(PRESENTATION_MAX_FOOD_CARDS)
    .readonly(),
  truncated: z.boolean(),
});
export type MenuCollectionBlock = z.infer<typeof menuCollectionBlockSchema>;

export const foodDetailBlockSchema = z.strictObject({
  type: z.literal('food_detail'),
  item: foodDetailDataSchema,
});
export type FoodDetailBlock = z.infer<typeof foodDetailBlockSchema>;

export const replyChoiceSchema = z.strictObject({
  label: text(REPLY_CHOICE_LABEL_MAX_LENGTH),
  message: text(REPLY_CHOICE_MESSAGE_MAX_LENGTH),
});
export type ReplyChoice = z.infer<typeof replyChoiceSchema>;

export const suggestedRepliesBlockSchema = z.strictObject({
  type: z.literal('suggested_replies'),
  choices: z
    .array(replyChoiceSchema)
    .min(1)
    .max(PRESENTATION_MAX_REPLY_CHOICES)
    .readonly(),
});
export type SuggestedRepliesBlock = z.infer<
  typeof suggestedRepliesBlockSchema
>;

export const cartSummaryBlockSchema = z.strictObject({
  type: z.literal('cart_summary'),
  cart: cartDataSchema,
});
export type CartSummaryBlock = z.infer<typeof cartSummaryBlockSchema>;

export const orderSummaryBlockSchema = z.strictObject({
  type: z.literal('order_summary'),
  order: orderDataSchema,
});
export type OrderSummaryBlock = z.infer<typeof orderSummaryBlockSchema>;

/** Backend-authored, bounded presentation blocks. The model never emits these. */
export const presentationBlockSchema = z.discriminatedUnion('type', [
  presentationTextBlockSchema,
  presentationNoticeBlockSchema,
  foodCardsBlockSchema,
  menuCollectionBlockSchema,
  foodDetailBlockSchema,
  suggestedRepliesBlockSchema,
  cartSummaryBlockSchema,
  orderSummaryBlockSchema,
]);
export type PresentationBlock = z.infer<typeof presentationBlockSchema>;

/**
 * Blocks are deliberately bounded and ordered so a compromised or misconfigured
 * producer cannot return an unbounded response or hide actions after choices.
 */
export const presentationBlocksSchema = z
  .array(presentationBlockSchema)
  .min(1)
  .max(PRESENTATION_MAX_BLOCKS)
  .refine(
    (blocks) =>
      blocks.filter((block) => block.type === 'suggested_replies').length <= 1,
    { error: 'at most one suggested_replies block is allowed' },
  )
  .refine(
    (blocks) => {
      const index = blocks.findIndex(
        (block) => block.type === 'suggested_replies',
      );
      return index === -1 || index === blocks.length - 1;
    },
    { error: 'suggested_replies must be the final block' },
  )
  .readonly();
export type PresentationBlocks = z.infer<typeof presentationBlocksSchema>;
