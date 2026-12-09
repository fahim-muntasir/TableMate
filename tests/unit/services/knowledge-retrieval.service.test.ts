import { describe, expect, it, vi } from 'vitest';
import { DatabaseError } from '../../../src/db/errors.js';
import { DomainError } from '../../../src/domain/errors.js';
import {
  IngestionError,
  KNOWLEDGE_EMBEDDING_DIMENSIONS,
} from '../../../src/domain/ingestion.js';
import {
  DEFAULT_MIN_SIMILARITY,
  DEFAULT_RETRIEVAL_TOP_K,
  RetrievalError,
} from '../../../src/domain/retrieval.js';
import type {
  ActiveEmbeddingConfigRecord,
  KnowledgeRetrievalRepository,
  RetrievalChunkMatch,
  RetrievalSearchInput,
} from '../../../src/repositories/knowledge-retrieval.repository.js';
import type { QueryEmbeddingService } from '../../../src/services/embedding.service.js';
import { createKnowledgeRetrievalService } from '../../../src/services/knowledge-retrieval.service.js';
import {
  createInMemoryKnowledgeRepository,
  createInMemoryRestaurantRepository,
} from '../../helpers/in-memory-knowledge-repositories.js';

const BISTRO = 'tablemate_bistro';
const GARDEN = 'spice_garden';
const MODEL = 'gemini-embedding-001';

/** A deterministic 1536-dimension vector: [3, 4, 0, ...] normalizes to 0.6/0.8. */
function validVector(): number[] {
  return Array.from({ length: KNOWLEDGE_EMBEDDING_DIMENSIONS }, (_, index) =>
    index === 0 ? 3 : index === 1 ? 4 : 0,
  );
}

function activeConfig(
  overrides: Partial<ActiveEmbeddingConfigRecord> = {},
): ActiveEmbeddingConfigRecord {
  return {
    embeddingModel: MODEL,
    embeddingDimensions: KNOWLEDGE_EMBEDDING_DIMENSIONS,
    ...overrides,
  };
}

function match(
  overrides: Partial<RetrievalChunkMatch> = {},
): RetrievalChunkMatch {
  return {
    chunkId: 'chunk_1',
    content: 'Dress code is smart casual.',
    distance: 0.1,
    restaurantId: BISTRO,
    documentId: 'doc_dress_code',
    documentKey: 'dress_code',
    documentTitle: 'Dress code',
    categoryId: 'category_policies',
    categoryKey: 'policies',
    categoryName: 'Policies',
    source: 'guest-policy',
    chunkIndex: 0,
    version: 2,
    metadata: { source: 'guest-policy', language: 'en' },
    ...overrides,
  };
}

interface RetrievalState {
  configs: ActiveEmbeddingConfigRecord[];
  results: RetrievalChunkMatch[];
  inputs: RetrievalSearchInput[];
}

function createRetrievalRepository(
  overrides: Partial<KnowledgeRetrievalRepository> = {},
): { repository: KnowledgeRetrievalRepository; state: RetrievalState } {
  const state: RetrievalState = {
    configs: [activeConfig()],
    results: [],
    inputs: [],
  };
  const repository: KnowledgeRetrievalRepository = {
    async findActiveEmbeddingConfigs() {
      return state.configs;
    },
    async searchChunks(input) {
      state.inputs.push(input);
      return state.results;
    },
    ...overrides,
  };

  return { repository, state };
}

async function createHarness(
  options: {
    configs?: ActiveEmbeddingConfigRecord[];
    results?: RetrievalChunkMatch[];
    embedQuery?: QueryEmbeddingService['embedQuery'];
    repositoryOverrides?: Partial<KnowledgeRetrievalRepository>;
    serviceDimensions?: number;
    serviceModel?: string;
  } = {},
) {
  const restaurantRepository = createInMemoryRestaurantRepository();
  const knowledgeRepository = createInMemoryKnowledgeRepository();

  await restaurantRepository.createWithProfile({
    id: BISTRO,
    profile: { name: 'TableMate Bistro' },
  });
  await restaurantRepository.createWithProfile({
    id: GARDEN,
    profile: { name: 'Spice Garden' },
  });

  const bistroPolicies = await knowledgeRepository.upsertCategory({
    restaurantId: BISTRO,
    key: 'policies',
    name: 'Policies',
  });
  const gardenPolicies = await knowledgeRepository.upsertCategory({
    restaurantId: GARDEN,
    key: 'policies',
    name: 'Policies',
  });
  const gardenOnly = await knowledgeRepository.upsertCategory({
    restaurantId: GARDEN,
    key: 'garden_only',
    name: 'Garden only',
  });

  const { repository, state } = createRetrievalRepository(
    options.repositoryOverrides,
  );
  if (options.configs !== undefined) {
    state.configs = options.configs;
  }
  if (options.results !== undefined) {
    state.results = options.results;
  }

  const embedQuery = vi.fn(
    options.embedQuery ?? (async () => validVector()),
  );
  const queryEmbeddingService: QueryEmbeddingService = {
    model: options.serviceModel ?? MODEL,
    dimensions:
      options.serviceDimensions ?? KNOWLEDGE_EMBEDDING_DIMENSIONS,
    embedQuery,
  };

  const service = createKnowledgeRetrievalService({
    restaurantRepository,
    knowledgeRepository,
    retrievalRepository: repository,
    queryEmbeddingService,
  });

  return {
    service,
    state,
    embedQuery,
    categories: { bistroPolicies, gardenPolicies, gardenOnly },
  };
}

async function expectCode(
  operation: Promise<unknown>,
  code: string,
): Promise<void> {
  await expect(operation).rejects.toMatchObject({ code });
}

describe('KnowledgeRetrievalService', () => {
  it('maps distance to similarity and returns the full structured chunk', async () => {
    const { service } = await createHarness({ results: [match()] });

    const results = await service.search(BISTRO, 'what is the dress code');

    expect(results).toEqual([
      {
        chunkId: 'chunk_1',
        content: 'Dress code is smart casual.',
        similarity: 0.9,
        restaurantId: BISTRO,
        documentId: 'doc_dress_code',
        documentKey: 'dress_code',
        documentTitle: 'Dress code',
        categoryId: 'category_policies',
        categoryKey: 'policies',
        categoryName: 'Policies',
        source: 'guest-policy',
        chunkIndex: 0,
        version: 2,
        metadata: { source: 'guest-policy', language: 'en' },
      },
    ]);
  });

  it('applies defaults and forwards a normalized query vector', async () => {
    const { service, state } = await createHarness({
      results: [match()],
    });

    await service.search(BISTRO, 'dress code');

    expect(state.inputs).toHaveLength(1);
    const input = state.inputs[0]!;
    expect(input.topK).toBe(DEFAULT_RETRIEVAL_TOP_K);
    expect(input.maxDistance).toBeCloseTo(1 - DEFAULT_MIN_SIMILARITY);
    expect(input.embeddingModel).toBe(MODEL);
    expect(input.embeddingDimensions).toBe(KNOWLEDGE_EMBEDDING_DIMENSIONS);
    expect(input.queryEmbedding).toHaveLength(KNOWLEDGE_EMBEDDING_DIMENSIONS);
    expect(input.queryEmbedding[0]).toBeCloseTo(0.6);
    expect(input.queryEmbedding[1]).toBeCloseTo(0.8);
    expect(input.categoryId).toBeUndefined();
    expect(input.metadataFilters).toBeUndefined();
  });

  it('forwards the category and metadata filters with explicit options', async () => {
    const { service, state, categories } = await createHarness({
      results: [match()],
    });

    await service.search(BISTRO, 'dress code', {
      topK: 3,
      minSimilarity: 0.5,
      categoryId: categories.bistroPolicies.id,
      metadataFilters: { source: 'guest-policy', language: 'en' },
    });

    const input = state.inputs[0]!;
    expect(input.topK).toBe(3);
    expect(input.maxDistance).toBeCloseTo(0.5);
    expect(input.categoryId).toBe(categories.bistroPolicies.id);
    expect(input.metadataFilters).toEqual({
      source: 'guest-policy',
      language: 'en',
    });
  });

  it('returns an empty list without embedding when nothing is active', async () => {
    const { service, embedQuery, state } = await createHarness({
      configs: [],
    });

    await expect(service.search(BISTRO, 'dress code')).resolves.toEqual([]);
    expect(embedQuery).not.toHaveBeenCalled();
    expect(state.inputs).toHaveLength(0);
  });

  it('returns an empty list when the threshold excludes every chunk', async () => {
    const { service } = await createHarness({ results: [] });

    await expect(service.search(BISTRO, 'unrelated')).resolves.toEqual([]);
  });

  it.each([
    ['an empty query', ''],
    ['a whitespace query', '   '],
    ['an overlong query', 'a'.repeat(1_001)],
  ])('rejects %s before any provider call', async (_label, query) => {
    const { service, embedQuery } = await createHarness();

    await expectCode(
      service.search(BISTRO, query),
      'VALIDATION_ERROR',
    );
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('rejects invalid options before any provider call', async () => {
    const { service, embedQuery } = await createHarness();

    await expectCode(
      service.search(BISTRO, 'dress code', { topK: 21 }),
      'VALIDATION_ERROR',
    );
    await expectCode(
      service.search(BISTRO, 'dress code', {
        metadataFilters: { reviewer: 'x' } as never,
      }),
      'VALIDATION_ERROR',
    );
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('rejects an unknown restaurant before embedding', async () => {
    const { service, embedQuery } = await createHarness();

    const operation = service.search('missing_bistro', 'dress code');
    await expect(operation).rejects.toBeInstanceOf(DomainError);
    await expectCode(operation, 'RESTAURANT_NOT_FOUND');
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('rejects a category owned by another restaurant before embedding', async () => {
    const { service, embedQuery, categories } = await createHarness();

    const operation = service.search(BISTRO, 'dress code', {
      categoryId: categories.gardenPolicies.id,
    });
    await expectCode(operation, 'KNOWLEDGE_CATEGORY_NOT_FOUND');
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('rejects a missing category before embedding', async () => {
    const { service, embedQuery } = await createHarness();

    await expectCode(
      service.search(BISTRO, 'dress code', { categoryId: 'missing_category' }),
      'KNOWLEDGE_CATEGORY_NOT_FOUND',
    );
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('resolves a stable category key to the tenant category before searching', async () => {
    const { service, state, categories } = await createHarness({
      results: [match()],
    });

    await service.search(BISTRO, 'dress code', { categoryKey: 'policies' });

    expect(state.inputs[0]?.categoryId).toBe(categories.bistroPolicies.id);
  });

  it('rejects a category key that belongs only to another restaurant', async () => {
    const { service, embedQuery } = await createHarness();

    await expectCode(
      service.search(BISTRO, 'dress code', { categoryKey: 'garden_only' }),
      'KNOWLEDGE_CATEGORY_NOT_FOUND',
    );
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('rejects using a category ID and key together', async () => {
    const { service, embedQuery, categories } = await createHarness();

    await expectCode(
      service.search(BISTRO, 'dress code', {
        categoryId: categories.bistroPolicies.id,
        categoryKey: 'policies',
      }),
      'VALIDATION_ERROR',
    );
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('refuses a mismatched embedding model before embedding', async () => {
    const { service, embedQuery } = await createHarness({
      configs: [activeConfig({ embeddingModel: 'other-embedding-model' })],
    });

    const operation = service.search(BISTRO, 'dress code');
    await expect(operation).rejects.toBeInstanceOf(RetrievalError);
    await expectCode(operation, 'RETRIEVAL_EMBEDDING_MISMATCH');
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('refuses mismatched embedding dimensions before embedding', async () => {
    const { service, embedQuery } = await createHarness({
      configs: [activeConfig({ embeddingDimensions: 768 })],
    });

    await expectCode(
      service.search(BISTRO, 'dress code'),
      'RETRIEVAL_EMBEDDING_MISMATCH',
    );
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('refuses a retrieval service that is not using the fixed dimension', async () => {
    const { service, embedQuery } = await createHarness({
      serviceDimensions: 768,
      configs: [activeConfig({ embeddingDimensions: 768 })],
    });

    await expectCode(
      service.search(BISTRO, 'dress code'),
      'RETRIEVAL_EMBEDDING_MISMATCH',
    );
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('blocks when only one published document has a different configuration', async () => {
    const { service, embedQuery } = await createHarness({
      configs: [activeConfig(), activeConfig({ embeddingDimensions: 768 })],
    });

    await expectCode(
      service.search(BISTRO, 'dress code'),
      'RETRIEVAL_EMBEDDING_MISMATCH',
    );
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('maps a provider failure to a retryable safe error', async () => {
    const { service } = await createHarness({
      embedQuery: async () => {
        throw new IngestionError('INGESTION_EMBEDDING_FAILED');
      },
    });

    const operation = service.search(BISTRO, 'dress code');
    await expectCode(operation, 'RETRIEVAL_EMBEDDING_FAILED');
    await operation.catch((error: unknown) => {
      expect(error).toBeInstanceOf(RetrievalError);
      expect((error as RetrievalError).retryable).toBe(true);
      expect((error as Error).message).not.toContain('api key');
    });
  });

  it('maps provider invalid-vector errors to a non-retryable safe error', async () => {
    const { service } = await createHarness({
      embedQuery: async () => {
        throw new IngestionError('INGESTION_EMBEDDING_INVALID');
      },
    });

    const operation = service.search(BISTRO, 'dress code');
    await expectCode(operation, 'RETRIEVAL_EMBEDDING_INVALID');
    await operation.catch((error: unknown) => {
      expect((error as RetrievalError).retryable).toBe(false);
    });
  });

  it.each([
    ['the wrong length', () => [1, 2, 3]],
    ['a non-finite value', () => validVector().map((v, i) => (i === 0 ? Number.NaN : v))],
    ['an all-zero vector', () => validVector().map(() => 0)],
  ])('rejects an invalid query vector with %s', async (_label, makeVector) => {
    const { service, state } = await createHarness({
      embedQuery: async () => makeVector(),
    });

    await expectCode(
      service.search(BISTRO, 'dress code'),
      'RETRIEVAL_EMBEDDING_INVALID',
    );
    expect(state.inputs).toHaveLength(0);
  });

  it('keeps the identity of non-embedding errors', async () => {
    const failure = new DatabaseError();
    const { service } = await createHarness({
      embedQuery: async () => {
        throw failure;
      },
    });

    await expect(service.search(BISTRO, 'dress code')).rejects.toBe(failure);
  });

  it('passes repository database errors through', async () => {
    const failure = new DatabaseError();
    const { service } = await createHarness({
      repositoryOverrides: {
        async findActiveEmbeddingConfigs() {
          throw failure;
        },
      },
    });

    await expect(service.search(BISTRO, 'dress code')).rejects.toBe(failure);
  });

  it('rejects invalid persisted metadata safely', async () => {
    const { service } = await createHarness({
      results: [match({ metadata: { tags: { nested: true } } })],
    });

    await expect(service.search(BISTRO, 'dress code')).rejects.toBeInstanceOf(
      DatabaseError,
    );
  });

  it('rejects a non-finite stored distance safely', async () => {
    const { service } = await createHarness({
      results: [match({ distance: Number.NaN })],
    });

    await expect(service.search(BISTRO, 'dress code')).rejects.toBeInstanceOf(
      DatabaseError,
    );
  });

  it('normalizes a null metadata snapshot to null', async () => {
    const { service } = await createHarness({
      results: [match({ metadata: null, source: null })],
    });

    await expect(service.search(BISTRO, 'dress code')).resolves.toMatchObject([
      { metadata: null, source: null },
    ]);
  });
});
