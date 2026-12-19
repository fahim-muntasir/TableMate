import { describe, expect, it } from 'vitest';
import {
  PRESENTATION_MAX_BLOCKS,
  PRESENTATION_MAX_FOOD_CARDS,
  PRESENTATION_MAX_REPLY_CHOICES,
  conversationMessageSchema,
  foodCardDataSchema,
  messageHistoryDataSchema,
  messageReplyDataSchema,
  presentationBlockSchema,
  presentationBlocksSchema,
  presentationImageSchema,
  suggestedRepliesBlockSchema,
} from '../src/index.js';

const foodCard = {
  menuItemId: 'vegetable_samosa',
  name: 'Vegetable Samosa',
  description: 'Crisp pastry filled with spiced potato and peas.',
  priceCents: 15_000,
  currency: 'BDT',
  available: true,
  isVegetarian: true,
  isSpicy: false,
  dietaryTags: ['vegetarian'],
  allergens: ['gluten'],
};

const foodDetail = {
  ...foodCard,
  ingredients: ['potato', 'peas', 'pastry'],
  preferenceTags: ['light'],
};

const cart = {
  lines: [
    {
      menuItemId: 'vegetable_samosa',
      name: 'Vegetable Samosa',
      quantity: 2,
      unitPriceCents: 15_000,
      lineTotalCents: 30_000,
      available: true,
    },
  ],
  itemCount: 2,
  subtotalCents: 30_000,
  totalCents: 30_000,
  currency: 'BDT',
};

const order = {
  orderId: 'ord_00000000-0000-4000-8000-000000000001',
  status: 'PENDING_CONFIRMATION',
  lines: [
    {
      menuItemId: 'vegetable_samosa',
      name: 'Vegetable Samosa',
      quantity: 2,
      unitPriceCents: 15_000,
      lineTotalCents: 30_000,
    },
  ],
  itemCount: 2,
  subtotalCents: 30_000,
  totalCents: 30_000,
  currency: 'BDT',
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:01:00.000Z',
  expiresAt: '2026-12-14T00:11:00.000Z',
  confirmedAt: null,
  cancelledAt: null,
};

describe('presentation contracts', () => {
  it('accepts every supported presentation block', () => {
    const blocks = [
      { type: 'text', text: 'Hello there.' },
      { type: 'notice', tone: 'warning', title: 'Heads up', text: 'Mock allergen data.' },
      {
        type: 'food_cards',
        title: 'Matching dishes',
        items: [{ ...foodCard, image: { src: '/dishes/samosa.jpg', alt: 'Samosa' } }],
        truncated: false,
      },
      {
        type: 'menu_collection',
        title: 'Starters menu',
        category: 'starters',
        items: [foodCard],
        truncated: true,
      },
      { type: 'food_detail', item: foodDetail },
      { type: 'cart_summary', cart },
      { type: 'order_summary', order },
      {
        type: 'suggested_replies',
        choices: [
          { label: 'Add one', message: 'Add one vegetable samosa.' },
          { label: 'Show starters', message: 'Show me the starters.' },
        ],
      },
    ];

    expect(presentationBlocksSchema.parse(blocks)).toEqual(blocks);
  });

  it('rejects unknown fields and unsupported block types', () => {
    expect(() =>
      presentationBlockSchema.parse({
        type: 'notice',
        tone: 'info',
        text: 'Safe notice.',
        html: '<script>alert(1)</script>',
      }),
    ).toThrow();
    expect(() =>
      presentationBlockSchema.parse({ type: 'html', html: '<b>Hi</b>' }),
    ).toThrow();
    expect(() =>
      foodCardDataSchema.parse({ ...foodCard, priceCents: 150.5 }),
    ).toThrow();
  });

  it('only allows site-relative image paths', () => {
    for (const src of [
      '/images/samosa.jpg',
      '/images/samosa.jpg?size=small',
      '/images/samosa.jpg#top',
    ]) {
      expect(presentationImageSchema.parse({ src, alt: 'Samosa' }).src).toBe(
        src,
      );
    }

    for (const src of [
      'https://evil.example/image.png',
      '//evil.example/image.png',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      '/images/../secret.png',
      '/images/samosa.jpg\n',
      'images/samosa.jpg',
      '/images\\samosa.jpg',
    ]) {
      expect(() =>
        presentationImageSchema.parse({ src, alt: 'Samosa' }),
      ).toThrow();
    }
  });

  it('bounds food cards and reply choices', () => {
    expect(() =>
      presentationBlockSchema.parse({
        type: 'food_cards',
        title: 'Too many',
        items: Array.from({ length: PRESENTATION_MAX_FOOD_CARDS + 1 }, () => foodCard),
        truncated: true,
      }),
    ).toThrow();

    expect(() =>
      suggestedRepliesBlockSchema.parse({
        choices: Array.from(
          { length: PRESENTATION_MAX_REPLY_CHOICES + 1 },
          (_, index) => ({ label: `Choice ${index}`, message: `Message ${index}` }),
        ),
      }),
    ).toThrow();

    expect(() =>
      suggestedRepliesBlockSchema.parse({
        choices: [{ label: '   ', message: 'Hello' }],
      }),
    ).toThrow();
  });

  it('allows at most one final suggested_replies block and a bounded block count', () => {
    const suggested = {
      type: 'suggested_replies',
      choices: [{ label: 'Menu', message: 'Show me the menu.' }],
    };

    expect(() =>
      presentationBlocksSchema.parse([suggested, suggested]),
    ).toThrow();
    expect(() =>
      presentationBlocksSchema.parse([
        suggested,
        { type: 'text', text: 'Hidden after actions.' },
      ]),
    ).toThrow();
    expect(() =>
      presentationBlocksSchema.parse(
        Array.from({ length: PRESENTATION_MAX_BLOCKS + 1 }, (_, index) => ({
          type: 'text',
          text: `Line ${index}`,
        })),
      ),
    ).toThrow();
    expect(() => presentationBlocksSchema.parse([])).toThrow();
  });

  it('allows optional assistant blocks but rejects blocks on user messages', () => {
    const assistant = {
      role: 'assistant',
      text: 'Here is the menu.',
      blocks: [{ type: 'menu_collection', title: 'Full menu', category: null, items: [foodCard], truncated: false }],
    };

    expect(messageReplyDataSchema.parse({ message: assistant })).toEqual({
      message: assistant,
    });
    expect(
      messageHistoryDataSchema.parse({ messages: [assistant] }).messages,
    ).toHaveLength(1);

    expect(() =>
      conversationMessageSchema.parse({
        role: 'user',
        text: 'Hello',
        blocks: [{ type: 'text', text: 'Injected' }],
      }),
    ).toThrow();
    expect(() =>
      conversationMessageSchema.parse({
        role: 'assistant',
        text: 'Hello',
        blocks: [],
      }),
    ).toThrow();
  });
});
