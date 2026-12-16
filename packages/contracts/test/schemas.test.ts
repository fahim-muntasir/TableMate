import { describe, expect, it } from 'vitest';
import {
  apiEnvelopeSchema,
  apiErrorEnvelopeSchema,
  emptyBodySchema,
  healthDataSchema,
  MESSAGE_MAX_LENGTH,
  MESSAGE_TEXT_MAX_LENGTH,
  menuItemDtoSchema,
  menuListDataSchema,
  messageHistoryDataSchema,
  messageReplyDataSchema,
  restaurantDataSchema,
  sendMessageBodySchema,
  sessionStateDataSchema,
  successEnvelopeSchema,
} from '../src/index.js';

const menuItem = {
  id: 'beguni',
  name: 'Beguni',
  description: 'Crispy eggplant fritters with gram flour.',
  category: 'starters',
  priceCents: 18_000,
  currency: 'BDT',
  isAvailable: true,
  isVegetarian: true,
  isSpicy: false,
  ingredients: ['eggplant', 'gram flour'],
  dietaryTags: ['vegetarian', 'vegan'],
  allergens: [],
  preferenceTags: ['light'],
};

const restaurant = {
  id: 'tablemate_bistro',
  name: 'TableMate Bistro',
  description: 'A neighbourhood bistro.',
  introduction: null,
  addressLine1: 'House 12, Road 7',
  addressLine2: 'Dhanmondi',
  city: 'Dhaka',
  postalCode: '1205',
  country: 'Bangladesh',
  phone: '+880 2 5550 1234',
  email: 'hello@tablematebistro.example',
  website: 'https://tablematebistro.example',
  timezone: 'Asia/Dhaka',
  openingHours: [{ day: 'monday', opens: '09:00', closes: '22:00' }],
  generalInfo: null,
};

describe('envelope schemas', () => {
  it('accepts a strict success envelope', () => {
    expect(
      successEnvelopeSchema(healthDataSchema).parse({
        ok: true,
        data: { status: 'ok', service: 'tablemate-api' },
      }),
    ).toEqual({ ok: true, data: { status: 'ok', service: 'tablemate-api' } });
  });

  it('rejects unknown fields on the envelope and the data', () => {
    expect(() =>
      successEnvelopeSchema(healthDataSchema).parse({
        ok: true,
        data: { status: 'ok', service: 'tablemate-api' },
        extra: true,
      }),
    ).toThrow();

    expect(() =>
      successEnvelopeSchema(healthDataSchema).parse({
        ok: true,
        data: { status: 'ok', service: 'tablemate-api', extra: true },
      }),
    ).toThrow();
  });

  it('accepts a strict error envelope', () => {
    expect(
      apiErrorEnvelopeSchema.parse({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Some of the request details were not valid.',
          retryable: false,
        },
      }),
    ).toMatchObject({ ok: false });
  });

  it('rejects malformed error codes and messages', () => {
    expect(() =>
      apiErrorEnvelopeSchema.parse({
        ok: false,
        error: { code: 'lowercase', message: 'Bad.', retryable: false },
      }),
    ).toThrow();

    expect(() =>
      apiErrorEnvelopeSchema.parse({
        ok: false,
        error: { code: 'VALIDATION_ERROR', message: '', retryable: false },
      }),
    ).toThrow();
  });

  it('accepts either envelope variant', () => {
    const schema = apiEnvelopeSchema(healthDataSchema);

    expect(schema.parse({ ok: true, data: { status: 'ok', service: 'tablemate-api' } })).toMatchObject({
      ok: true,
    });
    expect(
      schema.parse({
        ok: false,
        error: { code: 'INTERNAL_ERROR', message: 'Something went wrong.', retryable: true },
      }),
    ).toMatchObject({ ok: false });
  });
});

describe('menu contracts', () => {
  it('accepts a menu item without stock quantities', () => {
    expect(menuItemDtoSchema.parse(menuItem)).toEqual(menuItem);
  });

  it('rejects stock quantities on the public menu item', () => {
    expect(() =>
      menuItemDtoSchema.parse({ ...menuItem, stockQuantity: 10 }),
    ).toThrow();
  });

  it('rejects a malformed menu item id', () => {
    expect(() =>
      menuItemDtoSchema.parse({ ...menuItem, id: 'Not A Slug' }),
    ).toThrow();
  });

  it('accepts a menu list payload', () => {
    expect(
      menuListDataSchema.parse({
        items: [menuItem],
        count: 1,
        truncated: false,
      }),
    ).toMatchObject({ count: 1, truncated: false });
  });
});

describe('restaurant contract', () => {
  it('accepts a public profile with nullable fields', () => {
    expect(restaurantDataSchema.parse(restaurant)).toEqual(restaurant);
  });

  it('rejects internal persistence fields', () => {
    expect(() =>
      restaurantDataSchema.parse({
        ...restaurant,
        createdAt: '2026-12-12T00:00:00.000Z',
      }),
    ).toThrow();
  });

  it('rejects an invalid opening-hours clock time', () => {
    expect(() =>
      restaurantDataSchema.parse({
        ...restaurant,
        openingHours: [{ day: 'monday', opens: '9:00', closes: '22:00' }],
      }),
    ).toThrow();
  });

  it('accepts only HTTP and HTTPS website links', () => {
    expect(
      restaurantDataSchema.parse({
        ...restaurant,
        website: 'http://tablematebistro.example',
      }).website,
    ).toBe('http://tablematebistro.example');

    for (const website of [
      'javascript:alert(1)',
      'data:text/html,hi',
      'mailto:hello@tablematebistro.example',
    ]) {
      expect(() =>
        restaurantDataSchema.parse({ ...restaurant, website }),
      ).toThrow();
    }
  });
});

describe('session contract', () => {
  it('accepts inactive and active session states', () => {
    expect(
      sessionStateDataSchema.parse({
        active: false,
        startedAt: null,
        lastActivityAt: null,
      }),
    ).toEqual({ active: false, startedAt: null, lastActivityAt: null });

    const active = {
      active: true,
      startedAt: '2026-12-12T00:00:00.000Z',
      lastActivityAt: '2026-12-12T00:05:00.000Z',
    };
    expect(sessionStateDataSchema.parse(active)).toEqual(active);
  });

  it('requires timestamps exactly when a session is active', () => {
    expect(() =>
      sessionStateDataSchema.parse({
        active: true,
        startedAt: null,
        lastActivityAt: null,
      }),
    ).toThrow();

    expect(() =>
      sessionStateDataSchema.parse({
        active: false,
        startedAt: '2026-12-12T00:00:00.000Z',
        lastActivityAt: null,
      }),
    ).toThrow();
  });

  it('rejects non-ISO timestamps and internal identifiers', () => {
    expect(() =>
      sessionStateDataSchema.parse({
        active: true,
        startedAt: 'yesterday',
        lastActivityAt: '2026-12-12T00:05:00.000Z',
      }),
    ).toThrow();

    expect(() =>
      sessionStateDataSchema.parse({
        active: true,
        startedAt: '2026-12-12T00:00:00.000Z',
        lastActivityAt: '2026-12-12T00:05:00.000Z',
        sessionId: 'session_00000000-0000-4000-8000-000000000001',
      }),
    ).toThrow();
  });

  it('accepts only an empty session-route body', () => {
    expect(emptyBodySchema.parse({})).toEqual({});
    expect(() => emptyBodySchema.parse({ sessionId: 'session_x' })).toThrow();
    expect(() => emptyBodySchema.parse({ customerId: 'customer_1' })).toThrow();
  });
});

describe('message contracts', () => {
  it('trims and accepts a valid customer message', () => {
    expect(sendMessageBodySchema.parse({ message: '  Hello there  ' })).toEqual({
      message: 'Hello there',
    });
  });

  it('rejects empty, oversized, and non-string messages', () => {
    expect(() => sendMessageBodySchema.parse({ message: '   ' })).toThrow();
    expect(() =>
      sendMessageBodySchema.parse({
        message: 'a'.repeat(MESSAGE_MAX_LENGTH + 1),
      }),
    ).toThrow();
    expect(() => sendMessageBodySchema.parse({ message: 42 })).toThrow();
    expect(() => sendMessageBodySchema.parse({})).toThrow();
  });

  it('rejects client-supplied identity, tenant, price, and confirmation fields', () => {
    for (const extra of [
      { sessionId: 'session_00000000-0000-4000-8000-000000000001' },
      { customerId: 'customer_1' },
      { guestId: 'guest_aaaaaaaaaaaaaaaaaaaa' },
      { restaurantId: 'tablemate_bistro' },
      { priceCents: 1_000 },
      { totalCents: 1_000 },
      { confirmationId: 'conf_00000000-0000-4000-8000-000000000001' },
    ]) {
      expect(() =>
        sendMessageBodySchema.parse({ message: 'Hello', ...extra }),
      ).toThrow();
    }
  });

  it('accepts a strict assistant reply', () => {
    expect(
      messageReplyDataSchema.parse({
        message: { role: 'assistant', text: 'Welcome to TableMate Bistro.' },
      }),
    ).toEqual({
      message: { role: 'assistant', text: 'Welcome to TableMate Bistro.' },
    });
  });

  it('rejects unknown fields, invalid roles, and empty reply text', () => {
    expect(() =>
      messageReplyDataSchema.parse({
        message: { role: 'assistant', text: 'Hi', turnId: 'turn_1' },
      }),
    ).toThrow();
    expect(() =>
      messageReplyDataSchema.parse({
        message: { role: 'system', text: 'Hi' },
      }),
    ).toThrow();
    expect(() =>
      messageReplyDataSchema.parse({ message: { role: 'assistant', text: '  ' } }),
    ).toThrow();
  });

  it('accepts only user and assistant text in history', () => {
    const history = {
      messages: [
        { role: 'user', text: 'Hello' },
        { role: 'assistant', text: 'Welcome to TableMate Bistro.' },
      ],
    };
    expect(messageHistoryDataSchema.parse(history)).toEqual(history);
  });

  it('rejects tool payloads, extra roles, identifiers, and oversized text', () => {
    expect(() =>
      messageHistoryDataSchema.parse({
        messages: [{ role: 'tool', text: '{"ok":true}' }],
      }),
    ).toThrow();
    expect(() =>
      messageHistoryDataSchema.parse({
        messages: [{ role: 'user', text: 'Hello', toolCallId: 'call_1' }],
      }),
    ).toThrow();
    expect(() =>
      messageHistoryDataSchema.parse({
        messages: [
          { role: 'assistant', text: 'a'.repeat(MESSAGE_TEXT_MAX_LENGTH + 1) },
        ],
      }),
    ).toThrow();
  });
});
