import { describe, expect, it } from 'vitest';
import {
  MAX_KNOWLEDGE_DOCUMENT_LIMIT,
  createKnowledgeDocumentInputSchema,
  createRestaurantInputSchema,
  knowledgeMetadataSchema,
  listKnowledgeDocumentsOptionsSchema,
  openingHoursSchema,
  restaurantIdSchema,
  updateKnowledgeDocumentInputSchema,
  updateRestaurantProfileInputSchema,
} from '../../../src/domain/knowledge.js';

describe('restaurantIdSchema', () => {
  it('accepts stable lowercase slugs', () => {
    expect(restaurantIdSchema.parse('tablemate_bistro')).toBe('tablemate_bistro');
    expect(restaurantIdSchema.parse('spice-garden-2')).toBe('spice-garden-2');
  });

  it('rejects empty, uppercase, and spaced identifiers', () => {
    expect(restaurantIdSchema.safeParse('').success).toBe(false);
    expect(restaurantIdSchema.safeParse('TableMate').success).toBe(false);
    expect(restaurantIdSchema.safeParse('spice garden').success).toBe(false);
    expect(restaurantIdSchema.safeParse('-leading').success).toBe(false);
  });
});

describe('openingHoursSchema', () => {
  it('accepts 24-hour ranges for multiple services', () => {
    const parsed = openingHoursSchema.parse([
      { day: 'monday', opens: '11:00', closes: '15:00' },
      { day: 'monday', opens: '18:00', closes: '22:30' },
    ]);

    expect(parsed).toHaveLength(2);
  });

  it('rejects invalid times, unknown days, and empty schedules', () => {
    expect(
      openingHoursSchema.safeParse([
        { day: 'monday', opens: '9:00', closes: '22:00' },
      ]).success,
    ).toBe(false);
    expect(
      openingHoursSchema.safeParse([
        { day: 'funday', opens: '09:00', closes: '22:00' },
      ]).success,
    ).toBe(false);
    expect(openingHoursSchema.safeParse([]).success).toBe(false);
  });
});

describe('knowledgeMetadataSchema', () => {
  it('accepts flat scalar metadata', () => {
    const parsed = knowledgeMetadataSchema.parse({
      source: 'menu-team',
      reviewed: 2026,
      verified: true,
      note: null,
    });

    expect(parsed).toEqual({
      source: 'menu-team',
      reviewed: 2026,
      verified: true,
      note: null,
    });
  });

  it('rejects nested values and oversized key sets', () => {
    expect(
      knowledgeMetadataSchema.safeParse({ nested: { value: 1 } }).success,
    ).toBe(false);

    const tooManyKeys = Object.fromEntries(
      Array.from({ length: 51 }, (_, index) => [`key_${index}`, index]),
    );
    expect(knowledgeMetadataSchema.safeParse(tooManyKeys).success).toBe(false);
  });
});

describe('createRestaurantInputSchema', () => {
  const validProfile = {
    name: 'TableMate Bistro',
    city: 'Dhaka',
    openingHours: [{ day: 'monday', opens: '11:00', closes: '22:00' }],
  };

  it('accepts a restaurant with its profile', () => {
    const parsed = createRestaurantInputSchema.parse({
      id: 'tablemate_bistro',
      profile: validProfile,
    });

    expect(parsed.id).toBe('tablemate_bistro');
    expect(parsed.profile.name).toBe('TableMate Bistro');
  });

  it('rejects unknown fields and missing required profile fields', () => {
    expect(
      createRestaurantInputSchema.safeParse({
        id: 'tablemate_bistro',
        profile: { ...validProfile, unknown: true },
      }).success,
    ).toBe(false);
    expect(
      createRestaurantInputSchema.safeParse({
        id: 'tablemate_bistro',
        profile: { city: 'Dhaka' },
      }).success,
    ).toBe(false);
  });
});

describe('updateRestaurantProfileInputSchema', () => {
  it('accepts a partial profile update', () => {
    expect(
      updateRestaurantProfileInputSchema.parse({ phone: '+880 2 5550 1234' }),
    ).toEqual({ phone: '+880 2 5550 1234' });
  });

  it('rejects an empty update', () => {
    expect(updateRestaurantProfileInputSchema.safeParse({}).success).toBe(false);
  });
});

describe('createKnowledgeDocumentInputSchema', () => {
  const validDocument = {
    key: 'allergen_guide',
    categoryId: 'category_1',
    title: 'Allergen guide',
    content: 'Mock allergen data for the demo.',
  };

  it('accepts a document with optional metadata and status', () => {
    const parsed = createKnowledgeDocumentInputSchema.parse({
      ...validDocument,
      metadata: { source: 'menu-sheet' },
      status: 'PUBLISHED',
    });

    expect(parsed.status).toBe('PUBLISHED');
  });

  it('rejects unknown fields, invalid status, and missing required fields', () => {
    expect(
      createKnowledgeDocumentInputSchema.safeParse({
        ...validDocument,
        unknown: true,
      }).success,
    ).toBe(false);
    expect(
      createKnowledgeDocumentInputSchema.safeParse({
        ...validDocument,
        status: 'DELETED',
      }).success,
    ).toBe(false);
    expect(
      createKnowledgeDocumentInputSchema.safeParse({
        key: 'missing_title',
        categoryId: 'category_1',
        content: 'No title.',
      }).success,
    ).toBe(false);
  });
});

describe('updateKnowledgeDocumentInputSchema', () => {
  it('accepts a partial document update', () => {
    expect(
      updateKnowledgeDocumentInputSchema.parse({ title: 'Updated title' }),
    ).toEqual({ title: 'Updated title' });
  });

  it('rejects an empty update', () => {
    expect(updateKnowledgeDocumentInputSchema.safeParse({}).success).toBe(false);
  });
});

describe('listKnowledgeDocumentsOptionsSchema', () => {
  it('accepts filters and bounded pagination', () => {
    expect(
      listKnowledgeDocumentsOptionsSchema.parse({
        categoryId: 'category_1',
        status: 'PUBLISHED',
        limit: 25,
        offset: 10,
      }),
    ).toMatchObject({ limit: 25, offset: 10 });
  });

  it('rejects out-of-range pagination', () => {
    expect(listKnowledgeDocumentsOptionsSchema.safeParse({ limit: 0 }).success).toBe(
      false,
    );
    expect(
      listKnowledgeDocumentsOptionsSchema.safeParse({
        limit: MAX_KNOWLEDGE_DOCUMENT_LIMIT + 1,
      }).success,
    ).toBe(false);
    expect(
      listKnowledgeDocumentsOptionsSchema.safeParse({ offset: -1 }).success,
    ).toBe(false);
  });
});
