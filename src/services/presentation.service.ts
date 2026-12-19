import { z } from 'zod';
import {
  PRESENTATION_MAX_BLOCKS,
  PRESENTATION_MAX_FOOD_CARDS,
  PRESENTATION_MAX_REPLY_CHOICES,
  foodCardSchema,
  foodDetailSchema,
  presentationBlocksSchema,
  replyChoiceSchema,
  type FoodCard,
  type FoodDetail,
  type PresentationBlock,
  type ReplyChoice,
} from '../domain/presentation.js';
import { toOrderData } from '../domain/order-projection.js';
import {
  ALLERGENS,
  CURRENCY,
  DIETARY_TAGS,
  PREFERENCE_TAGS,
  allergenSchema,
  cartViewSchema,
  currencySchema,
  dietaryTagSchema,
  menuCategorySchema,
  menuItemIdSchema,
  orderSchema,
  preferenceTagSchema,
  type CartView,
  type MenuCategory,
  type Order,
} from '../domain/types.js';
import type { OrderApprovalResponse } from './order-approval-workflow.js';

export interface PresentationToolTraceEntry {
  readonly toolName: string;
  readonly input: unknown;
  readonly output: unknown;
}

export interface PresentationTraceOptions {
  readonly pendingOrder?: Order | undefined;
}

export interface PresentationService {
  /** Builds safe visual blocks from completed tool calls in this turn. */
  buildFromToolTrace(
    trace: readonly PresentationToolTraceEntry[],
    options?: PresentationTraceOptions,
  ): readonly PresentationBlock[];
  buildApprovalBlocks(
    approval: OrderApprovalResponse,
  ): readonly PresentationBlock[];
  buildOrderSummary(order: Order): readonly PresentationBlock[];
  buildCartSummary(cart: CartView): readonly PresentationBlock[];
  replyChoices(choices: readonly ReplyChoice[]): {
    readonly choices: readonly ReplyChoice[];
  };
}

const text = (max: number) => z.string().trim().min(1).max(max);
const nonNegativeInt = (max: number) =>
  z.number().int().nonnegative().max(max);

const CATEGORY_LABELS: Readonly<Record<MenuCategory, string>> = {
  starters: 'Starters',
  mains: 'Mains',
  desserts: 'Desserts',
  drinks: 'Drinks',
};

const toolMenuSummarySchema = z.object({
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
});

const toolMenuDetailSchema = toolMenuSummarySchema.extend({
  ingredients: z.array(text(80)).min(1).max(30).readonly(),
  preferenceTags: z
    .array(preferenceTagSchema)
    .max(PREFERENCE_TAGS.length)
    .readonly(),
});

const menuListDataSchema = z.object({
  items: z.array(toolMenuSummarySchema).max(50).readonly(),
  count: z.number().int().nonnegative().max(1_000),
  truncated: z.boolean(),
});

const menuItemDataSchema = z.object({
  item: toolMenuDetailSchema,
});

const availabilityDataSchema = z.object({
  menuItemId: menuItemIdSchema,
  name: text(80),
  available: z.boolean(),
  priceCents: nonNegativeInt(10_000_000),
  currency: currencySchema,
});

const getMenuInputSchema = z.object({
  category: menuCategorySchema.optional(),
});

const replyChoicesDataSchema = z.object({
  choices: z
    .array(replyChoiceSchema)
    .min(1)
    .max(PRESENTATION_MAX_REPLY_CHOICES)
    .readonly(),
});

const CART_TOOL_NAMES = new Set([
  'get_cart',
  'add_to_cart',
  'remove_from_cart',
  'update_cart_quantity',
]);

const ORDER_TOOL_NAMES = new Set([
  'create_order_draft',
  'get_order',
  'validate_order',
]);

const CONFIRM_CHOICES: readonly ReplyChoice[] = [
  { label: 'Confirm order', message: 'yes' },
  { label: 'Cancel order', message: 'no' },
];

function formatBdt(amountInPoisha: number): string {
  const taka = Math.floor(amountInPoisha / 100);
  const poisha = String(amountInPoisha % 100).padStart(2, '0');
  return `${CURRENCY} ${taka}.${poisha}`;
}

function successData(output: unknown): unknown | undefined {
  if (typeof output !== 'object' || output === null) {
    return undefined;
  }

  const record = output as { readonly ok?: unknown; readonly data?: unknown };
  return record.ok === true ? record.data : undefined;
}

function toFoodCard(item: z.infer<typeof toolMenuSummarySchema>): FoodCard {
  return foodCardSchema.parse({
    menuItemId: item.menuItemId,
    name: item.name,
    description: item.description,
    priceCents: item.priceCents,
    currency: item.currency,
    available: item.available,
    isVegetarian: item.isVegetarian,
    isSpicy: item.isSpicy,
    dietaryTags: [...item.dietaryTags],
    allergens: [...item.allergens],
  });
}

function toFoodDetail(
  item: z.infer<typeof toolMenuDetailSchema>,
): FoodDetail {
  return foodDetailSchema.parse({
    ...toFoodCard(item),
    ingredients: [...item.ingredients],
    preferenceTags: [...item.preferenceTags],
  });
}

function replaceBlock(
  blocks: PresentationBlock[],
  block: PresentationBlock,
  shouldReplace: (existing: PresentationBlock) => boolean,
): void {
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    const existing = blocks[index];
    if (existing !== undefined && shouldReplace(existing)) {
      blocks.splice(index, 1);
    }
  }
  blocks.push(block);
}

function addBlock(blocks: PresentationBlock[], block: PresentationBlock): void {
  if (
    block.type === 'menu_collection' ||
    block.type === 'food_cards' ||
    block.type === 'cart_summary' ||
    block.type === 'order_summary' ||
    block.type === 'suggested_replies'
  ) {
    replaceBlock(blocks, block, (existing) => existing.type === block.type);
    return;
  }

  if (block.type === 'food_detail') {
    replaceBlock(
      blocks,
      block,
      (existing) =>
        existing.type === 'food_detail' &&
        existing.item.menuItemId === block.item.menuItemId,
    );
    return;
  }

  if (block.type === 'notice') {
    replaceBlock(
      blocks,
      block,
      (existing) =>
        existing.type === 'notice' &&
        existing.tone === block.tone &&
        existing.text === block.text,
    );
    return;
  }

  blocks.push(block);
}

function finalizeBlocks(blocks: readonly PresentationBlock[]): readonly PresentationBlock[] {
  const suggestions = blocks.filter(
    (block): block is Extract<PresentationBlock, { type: 'suggested_replies' }> =>
      block.type === 'suggested_replies',
  );
  const latestSuggestion = suggestions.at(-1);
  const body = blocks.filter(
    (block) => block.type !== 'suggested_replies',
  );
  const maxBody = PRESENTATION_MAX_BLOCKS - (latestSuggestion === undefined ? 0 : 1);
  const boundedBody = body.slice(Math.max(0, body.length - maxBody));
  const result = latestSuggestion === undefined
    ? boundedBody
    : [...boundedBody, latestSuggestion];
  const parsed = presentationBlocksSchema.safeParse(result);
  return parsed.success ? parsed.data : [];
}

function toOrderBlock(order: Order): PresentationBlock | undefined {
  try {
    const parsed = orderSchema.safeParse(order);
    if (!parsed.success) {
      return undefined;
    }
    return {
      type: 'order_summary',
      order: toOrderData(parsed.data),
    };
  } catch {
    return undefined;
  }
}

function buildFromData(
  toolName: string,
  input: unknown,
  data: unknown,
  blocks: PresentationBlock[],
): void {
  if (CART_TOOL_NAMES.has(toolName)) {
    const cart = cartViewSchema.safeParse(data);
    if (cart.success) {
      addBlock(blocks, { type: 'cart_summary', cart: cart.data });
    }
    return;
  }

  if (ORDER_TOOL_NAMES.has(toolName)) {
    const order = toOrderBlock(data as Order);
    if (order !== undefined) {
      addBlock(blocks, order);
    }
    return;
  }

  switch (toolName) {
    case 'get_menu': {
      const result = menuListDataSchema.safeParse(data);
      if (!result.success) {
        return;
      }
      const parsedInput = getMenuInputSchema.safeParse(input);
      const category = parsedInput.success
        ? (parsedInput.data.category ?? null)
        : null;
      const items = result.data.items.slice(0, PRESENTATION_MAX_FOOD_CARDS);
      if (items.length === 0) {
        addBlock(blocks, {
          type: 'notice',
          tone: 'info',
          text: 'No dishes are available in this category right now.',
        });
        return;
      }
      addBlock(blocks, {
        type: 'menu_collection',
        title: category === null ? 'Full menu' : `${CATEGORY_LABELS[category]} menu`,
        category,
        items: items.map(toFoodCard),
        truncated: result.data.truncated || result.data.items.length > items.length,
      });
      return;
    }

    case 'filter_menu': {
      const result = menuListDataSchema.safeParse(data);
      if (!result.success) {
        return;
      }
      const items = result.data.items.slice(0, PRESENTATION_MAX_FOOD_CARDS);
      if (items.length === 0) {
        addBlock(blocks, {
          type: 'notice',
          tone: 'info',
          text: 'No dishes match those filters. Try a different budget or preference.',
        });
        return;
      }
      addBlock(blocks, {
        type: 'food_cards',
        title: 'Matching dishes',
        items: items.map(toFoodCard),
        truncated: result.data.truncated || result.data.items.length > items.length,
      });
      return;
    }

    case 'get_menu_item': {
      const result = menuItemDataSchema.safeParse(data);
      if (!result.success) {
        return;
      }
      addBlock(blocks, {
        type: 'food_detail',
        item: toFoodDetail(result.data.item),
      });
      return;
    }

    case 'check_availability': {
      const result = availabilityDataSchema.safeParse(data);
      if (!result.success) {
        return;
      }
      addBlock(blocks, {
        type: 'notice',
        tone: result.data.available ? 'success' : 'warning',
        text: result.data.available
          ? `${result.data.name} is available for ${formatBdt(result.data.priceCents)}.`
          : `${result.data.name} is currently unavailable.`,
      });
      return;
    }

    case 'offer_reply_choices': {
      const result = replyChoicesDataSchema.safeParse(data);
      if (!result.success) {
        return;
      }
      addBlock(blocks, {
        type: 'suggested_replies',
        choices: result.data.choices.map((choice) => ({ ...choice })),
      });
      return;
    }

    default:
      // search_restaurant_knowledge stays prose-only; unknown tools are ignored.
      return;
  }
}

/**
 * Builds backend-authored presentation blocks from validated tool results. The
 * model never supplies block shapes, prices, totals, or confirmation state.
 */
export function createPresentationService(): PresentationService {
  function buildOrderSummary(order: Order): readonly PresentationBlock[] {
    const block = toOrderBlock(order);
    return block === undefined ? [] : finalizeBlocks([block]);
  }

  function buildCartSummary(cart: CartView): readonly PresentationBlock[] {
    const parsed = cartViewSchema.safeParse(cart);
    return parsed.success
      ? finalizeBlocks([{ type: 'cart_summary', cart: parsed.data }])
      : [];
  }

  return {
    buildFromToolTrace(trace, options = {}) {
      const blocks: PresentationBlock[] = [];

      for (const entry of trace) {
        const data = successData(entry.output);
        if (data === undefined) {
          continue;
        }
        try {
          buildFromData(entry.toolName, entry.input, data, blocks);
        } catch {
          // One malformed tool result must never break the chat reply.
        }
      }

      if (options.pendingOrder !== undefined) {
        for (let index = blocks.length - 1; index >= 0; index -= 1) {
          if (blocks[index]?.type === 'cart_summary') {
            blocks.splice(index, 1);
          }
        }
        const pendingBlock = toOrderBlock(options.pendingOrder);
        if (pendingBlock !== undefined) {
          replaceBlock(
            blocks,
            pendingBlock,
            (existing) => existing.type === 'order_summary',
          );
        }
        addBlock(blocks, {
          type: 'suggested_replies',
          choices: CONFIRM_CHOICES.map((choice) => ({ ...choice })),
        });
      }

      return finalizeBlocks(blocks);
    },

    buildApprovalBlocks(approval) {
      if (approval.kind === 'confirmed') {
        return buildOrderSummary(approval.order);
      }
      if (approval.kind === 'awaiting') {
        const orderBlock = toOrderBlock(approval.order);
        const blocks: PresentationBlock[] = [];
        if (orderBlock !== undefined) {
          blocks.push(orderBlock);
        }
        blocks.push({
          type: 'suggested_replies',
          choices: CONFIRM_CHOICES.map((choice) => ({ ...choice })),
        });
        return finalizeBlocks(blocks);
      }
      if (approval.kind === 'declined') {
        return finalizeBlocks([
          {
            type: 'notice',
            tone: 'info',
            text: 'Pending order cancelled. Your cart is unchanged.',
          },
        ]);
      }
      if (approval.kind === 'resolved') {
        return finalizeBlocks([
          {
            type: 'notice',
            tone: 'info',
            text: 'That order confirmation has already been resolved.',
          },
        ]);
      }
      if (approval.kind === 'expired') {
        return finalizeBlocks([
          {
            type: 'notice',
            tone: 'warning',
            text: 'That pending order has expired. Please create a new order draft.',
          },
        ]);
      }
      // Missing and failed approvals never receive presentation blocks.
      return [];
    },

    buildOrderSummary,

    buildCartSummary,

    replyChoices(choices) {
      const parsed = z
        .array(replyChoiceSchema)
        .min(1)
        .max(PRESENTATION_MAX_REPLY_CHOICES)
        .parse(choices);
      return { choices: parsed.map((choice) => ({ ...choice })) };
    },
  };
}
