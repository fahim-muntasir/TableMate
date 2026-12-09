import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { IngestionError, KNOWLEDGE_EMBEDDING_DIMENSIONS } from '../../../src/domain/ingestion.js';
import type { CreateKnowledgeDocumentInput } from '../../../src/domain/knowledge.js';
import { createKnowledgeIngestionRepository } from '../../../src/repositories/knowledge-ingestion.repository.js';
import { createKnowledgeRetrievalRepository } from '../../../src/repositories/knowledge-retrieval.repository.js';
import { createKnowledgeRepository } from '../../../src/repositories/knowledge.repository.js';
import { createRestaurantRepository } from '../../../src/repositories/restaurant.repository.js';
import type {
  EmbeddingService,
  QueryEmbeddingService,
} from '../../../src/services/embedding.service.js';
import { createKnowledgeIngestionService } from '../../../src/services/knowledge-ingestion.service.js';
import { createKnowledgeRetrievalService } from '../../../src/services/knowledge-retrieval.service.js';
import { createKnowledgeService } from '../../../src/services/knowledge.service.js';
import { createRestaurantService } from '../../../src/services/restaurant.service.js';
import { useTestDatabase } from '../../helpers/database.js';

const testDatabase = useTestDatabase();

const BISTRO = 'tablemate_bistro';
const GARDEN = 'spice_garden';
const MODEL = 'test-embedding-model';

const DRESS_CONTENT =
  'Dress code is smart casual. Guests should avoid sportswear after 18:00.';
const PETS_CONTENT = 'Pets are not allowed in the indoor dining room.';
const PARKING_CONTENT =
  'Parking is available behind the restaurant after 17:00.';

function basisVector(index: number): number[] {
  return Array.from({ length: KNOWLEDGE_EMBEDDING_DIMENSIONS }, (_, position) =>
    position === index ? 1 : 0,
  );
}

/** Already unit length: 0.6^2 + 0.8^2 = 1. */
function halfVector(): number[] {
  const vector = basisVector(0).map(() => 0);
  vector[0] = 0.6;
  vector[1] = 0.8;
  return vector;
}

function vectorForText(text: string): number[] {
  if (text.includes('Dress code')) {
    return basisVector(0);
  }
  if (text.includes('Pets')) {
    return basisVector(1);
  }
  if (text.includes('Parking')) {
    return halfVector();
  }
  return basisVector(5);
}

function vectorForQuery(text: string): number[] {
  const normalized = text.toLowerCase();
  if (normalized.includes('dress')) {
    return basisVector(0);
  }
  if (normalized.includes('pet')) {
    return basisVector(1);
  }
  if (normalized.includes('parking')) {
    return halfVector();
  }
  return basisVector(9);
}

type TestEmbedding = EmbeddingService &
  QueryEmbeddingService & {
    embedTexts: ReturnType<typeof vi.fn>;
    embedQuery: ReturnType<typeof vi.fn>;
  };

function makeEmbeddingService(model = MODEL): TestEmbedding {
  return {
    model,
    dimensions: KNOWLEDGE_EMBEDDING_DIMENSIONS,
    embedTexts: vi.fn(async (texts: readonly string[]) =>
      texts.map((text) => vectorForText(text)),
    ),
    embedQuery: vi.fn(async (text: string) => vectorForQuery(text)),
  };
}

function createHarness(embedding: TestEmbedding = makeEmbeddingService()) {
  const prisma = testDatabase.database.prisma;
  const restaurantRepository = createRestaurantRepository(prisma);
  const knowledgeRepository = createKnowledgeRepository(prisma);
  const retrievalRepository = createKnowledgeRetrievalRepository(prisma);
  const restaurantService = createRestaurantService({
    repository: restaurantRepository,
  });
  const knowledgeService = createKnowledgeService({
    restaurantRepository,
    knowledgeRepository,
  });
  const ingestionService = createKnowledgeIngestionService({
    knowledgeRepository,
    ingestionRepository: createKnowledgeIngestionRepository(prisma),
    embeddingService: embedding,
  });
  const retrievalService = createKnowledgeRetrievalService({
    restaurantRepository,
    knowledgeRepository,
    retrievalRepository,
    queryEmbeddingService: embedding,
  });

  return {
    prisma,
    restaurantRepository,
    knowledgeRepository,
    retrievalRepository,
    restaurantService,
    knowledgeService,
    ingestionService,
    retrievalService,
    embedding,
  };
}

type Harness = ReturnType<typeof createHarness>;

async function seedRestaurant(harness: Harness, id = BISTRO) {
  await harness.restaurantService.createRestaurant({
    id,
    profile: { name: id === BISTRO ? 'TableMate Bistro' : 'Spice Garden' },
  });

  return {
    policies: await harness.knowledgeRepository.upsertCategory({
      restaurantId: id,
      key: 'policies',
      name: 'Policies',
    }),
    faqs: await harness.knowledgeRepository.upsertCategory({
      restaurantId: id,
      key: 'faqs',
      name: 'FAQs',
    }),
  };
}

interface SeedDocumentOptions {
  readonly restaurantId?: string;
  readonly key: string;
  readonly categoryId: string;
  readonly title: string;
  readonly content: string;
  readonly source?: string;
  readonly metadata?: Record<string, string>;
  readonly status?: CreateKnowledgeDocumentInput['status'];
}

async function seedDocument(
  harness: Harness,
  {
    restaurantId = BISTRO,
    key,
    categoryId,
    title,
    content,
    source,
    metadata,
    status,
  }: SeedDocumentOptions,
) {
  return harness.knowledgeService.createDocument(restaurantId, {
    key,
    categoryId,
    title,
    content,
    status: status ?? 'PUBLISHED',
    ...(source !== undefined ? { source } : {}),
    ...(metadata !== undefined ? { metadata } : {}),
  });
}

async function seedIngestedDocument(
  harness: Harness,
  options: SeedDocumentOptions,
) {
  const document = await seedDocument(harness, options);
  await harness.ingestionService.ingestDocument(
    options.restaurantId ?? BISTRO,
    document.id,
  );
  return document;
}

function retrievalServiceWith(
  harness: Harness,
  queryEmbeddingService: QueryEmbeddingService,
) {
  return createKnowledgeRetrievalService({
    restaurantRepository: harness.restaurantRepository,
    knowledgeRepository: harness.knowledgeRepository,
    retrievalRepository: harness.retrievalRepository,
    queryEmbeddingService,
  });
}

function rawVectorLiteral(vector: readonly number[]): string {
  return `[${vector.map((value) => String(value)).join(',')}]`;
}

describe('semantic knowledge retrieval', () => {
  it('ranks active chunks by cosine similarity and returns structured data', async () => {
    const harness = createHarness();
    const { policies, faqs } = await seedRestaurant(harness);
    const dress = await seedIngestedDocument(harness, {
      key: 'dress_code',
      categoryId: policies.id,
      title: 'Dress code',
      content: DRESS_CONTENT,
      source: 'guest-policy',
      metadata: { source: 'guest-policy', language: 'en' },
    });
    const parking = await seedIngestedDocument(harness, {
      key: 'parking',
      categoryId: faqs.id,
      title: 'Parking',
      content: PARKING_CONTENT,
      source: 'guest-services-faq',
      metadata: { source: 'guest-services-faq', language: 'en' },
    });

    const results = await harness.retrievalService.search(
      BISTRO,
      'What is the dress code?',
    );

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      documentId: dress.id,
      documentKey: 'dress_code',
      documentTitle: 'Dress code',
      restaurantId: BISTRO,
      categoryId: policies.id,
      categoryKey: 'policies',
      categoryName: 'Policies',
      source: 'guest-policy',
      chunkIndex: 0,
      version: 1,
      metadata: { source: 'guest-policy', language: 'en' },
      content: DRESS_CONTENT,
    });
    expect(results[0]!.similarity).toBeCloseTo(1, 6);
    expect(results[1]).toMatchObject({ documentId: parking.id });
    expect(results[1]!.similarity).toBeCloseTo(0.6, 6);
  });

  it('returns an explicit empty list when no chunk meets the threshold', async () => {
    const harness = createHarness();
    const { policies } = await seedRestaurant(harness);
    await seedIngestedDocument(harness, {
      key: 'dress_code',
      categoryId: policies.id,
      title: 'Dress code',
      content: DRESS_CONTENT,
    });

    await expect(
      harness.retrievalService.search(BISTRO, 'Do you sell gift cards?'),
    ).resolves.toEqual([]);
  });

  it('applies topK and the similarity threshold in SQL', async () => {
    const harness = createHarness();
    const { policies, faqs } = await seedRestaurant(harness);
    await seedIngestedDocument(harness, {
      key: 'dress_code',
      categoryId: policies.id,
      title: 'Dress code',
      content: DRESS_CONTENT,
    });
    await seedIngestedDocument(harness, {
      key: 'parking',
      categoryId: faqs.id,
      title: 'Parking',
      content: PARKING_CONTENT,
    });

    const all = await harness.retrievalService.search(
      BISTRO,
      'dress code',
      { minSimilarity: 0.5 },
    );
    expect(all).toHaveLength(2);

    const strict = await harness.retrievalService.search(
      BISTRO,
      'dress code',
      { minSimilarity: 0.9 },
    );
    expect(strict).toHaveLength(1);
    expect(strict[0]!.documentKey).toBe('dress_code');

    const limited = await harness.retrievalService.search(
      BISTRO,
      'dress code',
      { minSimilarity: 0, topK: 1 },
    );
    expect(limited).toHaveLength(1);
    expect(limited[0]!.documentKey).toBe('dress_code');
  });

  it('filters by category inside the restaurant', async () => {
    const harness = createHarness();
    const { policies, faqs } = await seedRestaurant(harness);
    const dress = await seedIngestedDocument(harness, {
      key: 'dress_code',
      categoryId: policies.id,
      title: 'Dress code',
      content: DRESS_CONTENT,
    });
    await seedIngestedDocument(harness, {
      key: 'pets',
      categoryId: faqs.id,
      title: 'Pets',
      content: PETS_CONTENT,
    });

    const results = await harness.retrievalService.search(
      BISTRO,
      'dress code and pets',
      { categoryId: policies.id, minSimilarity: 0 },
    );

    expect(results.map((result) => result.documentId)).toEqual([dress.id]);
  });

  it('resolves a stable category key within the tenant and rejects foreign keys', async () => {
    const harness = createHarness();
    const { policies, faqs } = await seedRestaurant(harness);
    await seedRestaurant(harness, GARDEN);
    await harness.knowledgeRepository.upsertCategory({
      restaurantId: GARDEN,
      key: 'garden_only',
      name: 'Garden only',
    });
    const dress = await seedIngestedDocument(harness, {
      key: 'dress_code',
      categoryId: policies.id,
      title: 'Dress code',
      content: DRESS_CONTENT,
    });
    await seedIngestedDocument(harness, {
      key: 'pets',
      categoryId: faqs.id,
      title: 'Pets',
      content: PETS_CONTENT,
    });

    const results = await harness.retrievalService.search(
      BISTRO,
      'dress code and pets',
      { categoryKey: 'policies', minSimilarity: 0 },
    );
    expect(results.map((result) => result.documentId)).toEqual([dress.id]);

    await expect(
      harness.retrievalService.search(BISTRO, 'dress code', {
        categoryKey: 'garden_only',
      }),
    ).rejects.toMatchObject({ code: 'KNOWLEDGE_CATEGORY_NOT_FOUND' });
  });

  it('applies exact-match metadata filters as bound parameters', async () => {
    const harness = createHarness();
    const { policies } = await seedRestaurant(harness);
    const guest = await seedIngestedDocument(harness, {
      key: 'dress_code',
      categoryId: policies.id,
      title: 'Dress code',
      content: DRESS_CONTENT,
      metadata: { source: 'guest-policy', language: 'en' },
    });
    await seedIngestedDocument(harness, {
      key: 'staff_dress_code',
      categoryId: policies.id,
      title: 'Staff dress code',
      content: 'Dress code is uniform for all staff on duty.',
      metadata: { source: 'kitchen-manual', language: 'en' },
    });

    const filtered = await harness.retrievalService.search(
      BISTRO,
      'dress code',
      { metadataFilters: { source: 'guest-policy' } },
    );
    expect(filtered.map((result) => result.documentId)).toEqual([guest.id]);

    const malicious = await harness.retrievalService.search(
      BISTRO,
      'dress code',
      { metadataFilters: { source: "guest-policy' OR 1=1 --" } },
    );
    expect(malicious).toEqual([]);
  });

  it('excludes draft and archived documents even when their chunks exist', async () => {
    const harness = createHarness();
    const { policies } = await seedRestaurant(harness);
    const published = await seedIngestedDocument(harness, {
      key: 'dress_code',
      categoryId: policies.id,
      title: 'Dress code',
      content: DRESS_CONTENT,
    });
    const archived = await seedIngestedDocument(harness, {
      key: 'pets',
      categoryId: policies.id,
      title: 'Pets',
      content: PETS_CONTENT,
    });
    const draft = await seedIngestedDocument(harness, {
      key: 'parking',
      categoryId: policies.id,
      title: 'Parking',
      content: PARKING_CONTENT,
    });

    await harness.knowledgeService.updateDocument(BISTRO, archived.id, {
      status: 'ARCHIVED',
    });
    await harness.knowledgeService.updateDocument(BISTRO, draft.id, {
      status: 'DRAFT',
    });

    const results = await harness.retrievalService.search(
      BISTRO,
      'dress code pets parking',
      { minSimilarity: 0 },
    );

    expect(results.map((result) => result.documentId)).toEqual([
      published.id,
    ]);
    // The chunks still exist; only retrieval visibility changed.
    expect(await harness.prisma.knowledgeChunk.count()).toBe(3);
  });

  it('hides a document with a failed ingestion and restores it on retry', async () => {
    const harness = createHarness();
    const { policies } = await seedRestaurant(harness);
    await seedIngestedDocument(harness, {
      key: 'dress_code',
      categoryId: policies.id,
      title: 'Dress code',
      content: DRESS_CONTENT,
    });
    const pets = await seedIngestedDocument(harness, {
      key: 'pets',
      categoryId: policies.id,
      title: 'Pets',
      content: PETS_CONTENT,
    });

    await harness.knowledgeService.updateDocument(BISTRO, pets.id, {
      content: 'Pets policy has been updated for the terrace.',
    });
    harness.embedding.embedTexts.mockRejectedValueOnce(
      new IngestionError('INGESTION_EMBEDDING_FAILED'),
    );

    await expect(
      harness.ingestionService.ingestDocument(BISTRO, pets.id),
    ).rejects.toMatchObject({ code: 'INGESTION_EMBEDDING_FAILED' });

    expect(
      await harness.retrievalService.search(BISTRO, 'pets policy'),
    ).toEqual([]);

    const retried = await harness.ingestionService.ingestDocument(
      BISTRO,
      pets.id,
    );
    expect(retried).toMatchObject({ outcome: 'INGESTED', version: 2 });

    const restored = await harness.retrievalService.search(
      BISTRO,
      'pets policy',
    );
    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({
      documentId: pets.id,
      version: 2,
      content: 'Pets policy has been updated for the terrace.',
    });
  });

  it('returns only the active version after reprocessing', async () => {
    const harness = createHarness();
    const { policies } = await seedRestaurant(harness);
    const document = await seedIngestedDocument(harness, {
      key: 'dress_code',
      categoryId: policies.id,
      title: 'Dress code',
      content: DRESS_CONTENT,
    });

    await harness.knowledgeService.updateDocument(BISTRO, document.id, {
      content: 'Dress code is business casual for dinner service.',
    });
    const reprocessed = await harness.ingestionService.ingestDocument(
      BISTRO,
      document.id,
    );
    expect(reprocessed).toMatchObject({ outcome: 'INGESTED', version: 2 });

    // Write a stale chunk that still points at the active ingestion row but
    // carries the retired version; the SQL version join must exclude it.
    const ingestionRow =
      await harness.prisma.knowledgeDocumentIngestion.findFirstOrThrow({
        where: { restaurantId: BISTRO, documentId: document.id },
      });

    await harness.prisma.$executeRaw`
      INSERT INTO "KnowledgeChunk" (
        "id", "restaurantId", "documentId", "ingestionId", "version",
        "chunkIndex", "categoryId", "title", "source", "content",
        "contentHash", "metadata", "embedding", "createdAt"
      ) VALUES (
        ${`chk_${randomUUID()}`}, ${BISTRO}, ${document.id},
        ${ingestionRow.id}, 1, 99, ${policies.id}, 'Stale dress code',
        NULL, 'Dress code from a retired version.', 'stale',
        NULL, ${rawVectorLiteral(basisVector(0))}::vector, NOW()
      )
    `;

    const results = await harness.retrievalService.search(
      BISTRO,
      'dress code',
      { minSimilarity: 0 },
    );

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      version: 2,
      content: 'Dress code is business casual for dinner service.',
    });
    expect(results.map((result) => result.content)).not.toContain(
      'Dress code from a retired version.',
    );
  });

  it('returns nothing for an empty knowledge base without embedding', async () => {
    const harness = createHarness();
    await seedRestaurant(harness);
    const embedQuery = vi.fn(async () => basisVector(0));
    const service = retrievalServiceWith(harness, {
      model: MODEL,
      dimensions: KNOWLEDGE_EMBEDDING_DIMENSIONS,
      embedQuery,
    });

    await expect(service.search(BISTRO, 'dress code')).resolves.toEqual([]);
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('isolates tenants with identical vectors', async () => {
    const harness = createHarness();
    const bistro = await seedRestaurant(harness, BISTRO);
    const garden = await seedRestaurant(harness, GARDEN);
    const bistroDocument = await seedIngestedDocument(harness, {
      restaurantId: BISTRO,
      key: 'dress_code',
      categoryId: bistro.policies.id,
      title: 'Bistro dress code',
      content: DRESS_CONTENT,
    });
    const gardenDocument = await seedIngestedDocument(harness, {
      restaurantId: GARDEN,
      key: 'dress_code',
      categoryId: garden.policies.id,
      title: 'Garden dress code',
      content: DRESS_CONTENT,
    });

    const bistroResults = await harness.retrievalService.search(
      BISTRO,
      'dress code',
    );
    const gardenResults = await harness.retrievalService.search(
      GARDEN,
      'dress code',
    );

    expect(bistroResults.map((result) => result.documentId)).toEqual([
      bistroDocument.id,
    ]);
    expect(gardenResults.map((result) => result.documentId)).toEqual([
      gardenDocument.id,
    ]);
    expect(bistroResults[0]!.restaurantId).toBe(BISTRO);
    expect(gardenResults[0]!.restaurantId).toBe(GARDEN);
  });

  it('rejects unknown restaurants, malformed ids, and foreign categories', async () => {
    const harness = createHarness();
    const bistro = await seedRestaurant(harness, BISTRO);
    const garden = await seedRestaurant(harness, GARDEN);
    await seedIngestedDocument(harness, {
      restaurantId: GARDEN,
      key: 'dress_code',
      categoryId: garden.policies.id,
      title: 'Garden dress code',
      content: DRESS_CONTENT,
    });

    await expect(
      harness.retrievalService.search('missing_bistro', 'dress code'),
    ).rejects.toMatchObject({ code: 'RESTAURANT_NOT_FOUND' });
    await expect(
      harness.retrievalService.search('Not A Slug', 'dress code'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      harness.retrievalService.search(BISTRO, 'dress code', {
        categoryId: garden.policies.id,
      }),
    ).rejects.toMatchObject({ code: 'KNOWLEDGE_CATEGORY_NOT_FOUND' });
    expect(bistro.policies.id).not.toBe(garden.policies.id);
  });

  it('refuses a mismatched embedding configuration before embedding', async () => {
    const harness = createHarness();
    const { policies } = await seedRestaurant(harness);
    await seedIngestedDocument(harness, {
      key: 'dress_code',
      categoryId: policies.id,
      title: 'Dress code',
      content: DRESS_CONTENT,
    });

    const embedQuery = vi.fn(async () => basisVector(0));
    const service = retrievalServiceWith(harness, {
      model: 'other-embedding-model',
      dimensions: KNOWLEDGE_EMBEDDING_DIMENSIONS,
      embedQuery,
    });

    await expect(service.search(BISTRO, 'dress code')).rejects.toMatchObject({
      code: 'RETRIEVAL_EMBEDDING_MISMATCH',
    });
    expect(embedQuery).not.toHaveBeenCalled();
  });

  it('maps a query embedding provider failure to a safe error', async () => {
    const harness = createHarness();
    const { policies } = await seedRestaurant(harness);
    await seedIngestedDocument(harness, {
      key: 'dress_code',
      categoryId: policies.id,
      title: 'Dress code',
      content: DRESS_CONTENT,
    });

    const service = retrievalServiceWith(harness, {
      model: MODEL,
      dimensions: KNOWLEDGE_EMBEDDING_DIMENSIONS,
      async embedQuery() {
        throw new IngestionError('INGESTION_EMBEDDING_FAILED');
      },
    });

    await expect(service.search(BISTRO, 'dress code')).rejects.toMatchObject({
      code: 'RETRIEVAL_EMBEDDING_FAILED',
    });
  });

  it('keeps every repository filter restaurant-scoped and configuration-scoped', async () => {
    const harness = createHarness();
    const bistro = await seedRestaurant(harness, BISTRO);
    const garden = await seedRestaurant(harness, GARDEN);
    const bistroDocument = await seedIngestedDocument(harness, {
      restaurantId: BISTRO,
      key: 'dress_code',
      categoryId: bistro.policies.id,
      title: 'Bistro dress code',
      content: DRESS_CONTENT,
    });
    await seedIngestedDocument(harness, {
      restaurantId: GARDEN,
      key: 'dress_code',
      categoryId: garden.policies.id,
      title: 'Garden dress code',
      content: DRESS_CONTENT,
    });

    const configs =
      await harness.retrievalRepository.findActiveEmbeddingConfigs(BISTRO);
    expect(configs).toEqual([
      {
        embeddingModel: MODEL,
        embeddingDimensions: KNOWLEDGE_EMBEDDING_DIMENSIONS,
      },
    ]);

    const searchInput = {
      restaurantId: BISTRO,
      queryEmbedding: basisVector(0),
      embeddingModel: MODEL,
      embeddingDimensions: KNOWLEDGE_EMBEDDING_DIMENSIONS,
      topK: 10,
      maxDistance: 1,
    } as const;

    const own = await harness.retrievalRepository.searchChunks(searchInput);
    expect(own.map((row) => row.documentId)).toEqual([bistroDocument.id]);

    const wrongModel = await harness.retrievalRepository.searchChunks({
      ...searchInput,
      embeddingModel: 'other-embedding-model',
    });
    expect(wrongModel).toEqual([]);

    const wrongTenantConfigs =
      await harness.retrievalRepository.findActiveEmbeddingConfigs(GARDEN);
    expect(wrongTenantConfigs).toHaveLength(1);
    expect(wrongTenantConfigs[0]?.embeddingModel).toBe(MODEL);
  });
});
