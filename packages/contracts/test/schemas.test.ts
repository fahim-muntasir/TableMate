import { describe, expect, it } from 'vitest';
import {
  apiEnvelopeSchema,
  apiErrorEnvelopeSchema,
  emptyBodySchema,
  healthDataSchema,
  menuItemDtoSchema,
  menuListDataSchema,
  restaurantDataSchema,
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
