import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MIN_SIMILARITY,
  DEFAULT_RETRIEVAL_TOP_K,
  MAX_RETRIEVAL_QUERY_LENGTH,
  MAX_RETRIEVAL_TOP_K,
  RETRIEVAL_METADATA_FILTER_KEYS,
  RetrievalError,
  retrievalMetadataFiltersSchema,
  retrievalOptionsSchema,
  retrievalQuerySchema,
} from '../../../src/domain/retrieval.js';

describe('retrievalQuerySchema', () => {
  it('trims and accepts a normal query', () => {
    expect(retrievalQuerySchema.parse('  late check-in  ')).toBe(
      'late check-in',
    );
  });

  it('rejects an empty or whitespace-only query', () => {
    expect(retrievalQuerySchema.safeParse('').success).toBe(false);
    expect(retrievalQuerySchema.safeParse('   ').success).toBe(false);
  });

  it('rejects a query above the character limit', () => {
    expect(
      retrievalQuerySchema.safeParse('a'.repeat(MAX_RETRIEVAL_QUERY_LENGTH))
        .success,
    ).toBe(true);
    expect(
      retrievalQuerySchema.safeParse('a'.repeat(MAX_RETRIEVAL_QUERY_LENGTH + 1))
        .success,
    ).toBe(false);
  });

  it('rejects a non-string query', () => {
    expect(retrievalQuerySchema.safeParse(42).success).toBe(false);
  });
});

describe('retrievalOptionsSchema', () => {
  it('accepts an empty object so defaults apply', () => {
    expect(retrievalOptionsSchema.parse({})).toEqual({});
  });

  it('accepts the full option set', () => {
    expect(
      retrievalOptionsSchema.parse({
        topK: 3,
        minSimilarity: 0.5,
        categoryId: 'category_policies',
        metadataFilters: { source: 'guest-policy', language: 'en' },
      }),
    ).toEqual({
      topK: 3,
      minSimilarity: 0.5,
      categoryId: 'category_policies',
      metadataFilters: { source: 'guest-policy', language: 'en' },
    });
  });

  it('accepts a stable category key as an alternative to an ID', () => {
    expect(
      retrievalOptionsSchema.parse({ categoryKey: 'ingredients_allergens' }),
    ).toEqual({ categoryKey: 'ingredients_allergens' });
  });

  it('rejects a category ID and key together', () => {
    expect(
      retrievalOptionsSchema.safeParse({
        categoryId: 'category_policies',
        categoryKey: 'policies',
      }).success,
    ).toBe(false);
  });

  it('rejects an invalid category key', () => {
    expect(
      retrievalOptionsSchema.safeParse({ categoryKey: 'Ingredients Allergens' })
        .success,
    ).toBe(false);
  });

  it('rejects an unknown option key', () => {
    expect(
      retrievalOptionsSchema.safeParse({ restaurantId: 'other_tenant' })
        .success,
    ).toBe(false);
  });

  it('bounds topK to the inclusive range', () => {
    expect(retrievalOptionsSchema.safeParse({ topK: 1 }).success).toBe(true);
    expect(
      retrievalOptionsSchema.safeParse({ topK: MAX_RETRIEVAL_TOP_K }).success,
    ).toBe(true);
    expect(retrievalOptionsSchema.safeParse({ topK: 0 }).success).toBe(false);
    expect(
      retrievalOptionsSchema.safeParse({ topK: MAX_RETRIEVAL_TOP_K + 1 }).success,
    ).toBe(false);
    expect(retrievalOptionsSchema.safeParse({ topK: 2.5 }).success).toBe(false);
  });

  it('rejects non-finite or out-of-range similarity thresholds', () => {
    expect(
      retrievalOptionsSchema.safeParse({ minSimilarity: Number.NaN }).success,
    ).toBe(false);
    expect(
      retrievalOptionsSchema.safeParse({ minSimilarity: Number.POSITIVE_INFINITY })
        .success,
    ).toBe(false);
    expect(
      retrievalOptionsSchema.safeParse({ minSimilarity: -1.01 }).success,
    ).toBe(false);
    expect(retrievalOptionsSchema.safeParse({ minSimilarity: 1.01 }).success).toBe(
      false,
    );
    expect(retrievalOptionsSchema.safeParse({ minSimilarity: -1 }).success).toBe(
      true,
    );
    expect(retrievalOptionsSchema.safeParse({ minSimilarity: 1 }).success).toBe(
      true,
    );
  });
});

describe('retrievalMetadataFiltersSchema', () => {
  it('accepts every allowlisted key', () => {
    const filters = Object.fromEntries(
      RETRIEVAL_METADATA_FILTER_KEYS.map((key) => [key, 'value']),
    );

    expect(retrievalMetadataFiltersSchema.parse(filters)).toEqual(filters);
  });

  it('rejects an empty filter object', () => {
    expect(retrievalMetadataFiltersSchema.safeParse({}).success).toBe(false);
  });

  it('rejects a key outside the allowlist', () => {
    expect(
      retrievalMetadataFiltersSchema.safeParse({ reviewer: 'someone' }).success,
    ).toBe(false);
  });

  it('rejects empty, overlong, and non-string values', () => {
    expect(
      retrievalMetadataFiltersSchema.safeParse({ source: '  ' }).success,
    ).toBe(false);
    expect(
      retrievalMetadataFiltersSchema.safeParse({ source: 'a'.repeat(201) })
        .success,
    ).toBe(false);
    expect(
      retrievalMetadataFiltersSchema.safeParse({ source: 7 }).success,
    ).toBe(false);
  });
});

describe('retrieval defaults', () => {
  it('exposes bounded, documented defaults', () => {
    expect(DEFAULT_RETRIEVAL_TOP_K).toBe(5);
    expect(MAX_RETRIEVAL_TOP_K).toBe(20);
    expect(DEFAULT_MIN_SIMILARITY).toBe(0.35);
  });
});

describe('RetrievalError', () => {
  it('exposes safe fixed messages and retryability', () => {
    const mismatch = new RetrievalError('RETRIEVAL_EMBEDDING_MISMATCH');
    expect(mismatch.name).toBe('RetrievalError');
    expect(mismatch.retryable).toBe(false);
    expect(mismatch.message).not.toContain('SELECT');

    expect(new RetrievalError('RETRIEVAL_EMBEDDING_FAILED').retryable).toBe(
      true,
    );
    expect(new RetrievalError('RETRIEVAL_EMBEDDING_INVALID').retryable).toBe(
      false,
    );
  });
});
