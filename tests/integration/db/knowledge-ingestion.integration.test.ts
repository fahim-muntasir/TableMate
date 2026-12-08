import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { IngestionError } from '../../../src/domain/ingestion.js';
import type { CreateKnowledgeDocumentInput } from '../../../src/domain/knowledge.js';
import { createKnowledgeIngestionRepository } from '../../../src/repositories/knowledge-ingestion.repository.js';
import { createKnowledgeRepository } from '../../../src/repositories/knowledge.repository.js';
import { createRestaurantRepository } from '../../../src/repositories/restaurant.repository.js';
import type { EmbeddingService } from '../../../src/services/embedding.service.js';
import { createKnowledgeIngestionService } from '../../../src/services/knowledge-ingestion.service.js';
import { createKnowledgeService } from '../../../src/services/knowledge.service.js';
import { createRestaurantService } from '../../../src/services/restaurant.service.js';
import { useTestDatabase } from '../../helpers/database.js';

const testDatabase = useTestDatabase();

const BISTRO = 'tablemate_bistro';
const GARDEN = 'spice_garden';

function longContent(prefix: string): string {
  return Array.from({ length: 8 }, (_, index) =>
    [
      `${prefix} paragraph ${index}.`,
      'Guests are seated promptly and reservations are held for fifteen minutes.',
      'Walk-ins are welcome whenever seating is available and the kitchen is open.',
    ].join(' '),
  ).join('\n\n');
}

function documentInput(
  categoryId: string,
  overrides: Partial<CreateKnowledgeDocumentInput> = {},
): CreateKnowledgeDocumentInput {
  return {
    key: 'reservation_policy',
    categoryId,
    title: 'Reservation policy',
    content: longContent('Reservation policy'),
    description: 'How reservations are handled.',
    source: 'Front-of-house handbook',
    metadata: { language: 'en', reviewed: '2026-12-08' },
    status: 'PUBLISHED',
    ...overrides,
  };
}

function unitVector(): number[] {
  return Array.from({ length: 1536 }, (_, index) => (index === 0 ? 1 : 0));
}

type TestEmbedding = EmbeddingService & {
  embedTexts: ReturnType<typeof vi.fn>;
};

function makeEmbeddingService(): TestEmbedding {
  return {
    model: 'test-embedding-model',
    dimensions: 1536,
    embedTexts: vi.fn(async (texts: readonly string[]) =>
      texts.map(() => unitVector()),
    ),
  };
}

function createHarness(embedding: TestEmbedding = makeEmbeddingService()) {
  const prisma = testDatabase.database.prisma;
  const restaurantRepository = createRestaurantRepository(prisma);
  const knowledgeRepository = createKnowledgeRepository(prisma);
  const ingestionRepository = createKnowledgeIngestionRepository(prisma);

  const knowledgeService = createKnowledgeService({
    restaurantRepository,
    knowledgeRepository,
  });
  const ingestionService = createKnowledgeIngestionService({
    knowledgeRepository,
    ingestionRepository,
    embeddingService: embedding,
  });

  return {
    prisma,
    restaurantRepository,
    knowledgeRepository,
    ingestionRepository,
    restaurantService: createRestaurantService({
      repository: restaurantRepository,
    }),
    knowledgeService,
    ingestionService,
    embedding,
  };
}

async function seedRestaurant(
  harness: ReturnType<typeof createHarness>,
  id = BISTRO,
) {
  await harness.restaurantService.createRestaurant({
    id,
    profile: { name: id === BISTRO ? 'TableMate Bistro' : 'Spice Garden' },
  });
  return harness.knowledgeRepository.upsertCategory({
    restaurantId: id,
    key: 'policies',
    name: 'Policies',
  });
}

async function seedDocument(
  harness: ReturnType<typeof createHarness>,
  restaurantId = BISTRO,
  overrides: Partial<CreateKnowledgeDocumentInput> = {},
) {
  const category = await seedRestaurant(harness, restaurantId);
  const document = await harness.knowledgeService.createDocument(
    restaurantId,
    documentInput(category.id, overrides),
  );

  return { category, document };
}

function rawVectorLiteral(vector: readonly number[]): string {
  return `[${vector.map((value) => String(value)).join(',')}]`;
}

describe('knowledge ingestion persistence', () => {
  it('persists normalized 1536-dimension vectors and the HNSW index', async () => {
    const harness = createHarness();
    const { category, document } = await seedDocument(harness);

    const result = await harness.ingestionService.ingestDocument(
      BISTRO,
      document.id,
    );

    expect(result.outcome).toBe('INGESTED');
    expect(result.version).toBe(1);
    expect(result.chunkCount).toBeGreaterThan(1);

    const chunks = await harness.ingestionService.listChunks(
      BISTRO,
      document.id,
    );
    expect(chunks).toHaveLength(result.chunkCount);
    expect(chunks.map((chunk) => chunk.chunkIndex)).toEqual(
      Array.from({ length: result.chunkCount }, (_, index) => index),
    );
    for (const chunk of chunks) {
      expect(chunk).toMatchObject({
        restaurantId: BISTRO,
        documentId: document.id,
        categoryId: category.id,
        title: 'Reservation policy',
        source: 'Front-of-house handbook',
        metadata: { language: 'en', reviewed: '2026-12-08' },
        version: 1,
      });
      expect(chunk.content.length).toBeGreaterThan(0);
      expect(chunk.contentHash).toMatch(/^[a-f0-9]{64}$/);
    }

    const rows = await harness.prisma.$queryRaw<
      Array<{ dims: number; text: string }>
    >`
      SELECT vector_dims("embedding") AS dims, "embedding"::text AS text
      FROM "KnowledgeChunk"
      WHERE "documentId" = ${document.id}
      ORDER BY "chunkIndex"
    `;
    expect(rows.length).toBe(result.chunkCount);
    for (const row of rows) {
      expect(row.dims).toBe(1536);
      const values = JSON.parse(row.text) as number[];
      const norm = Math.sqrt(
        values.reduce((sum, value) => sum + value * value, 0),
      );
      expect(norm).toBeCloseTo(1, 5);
    }

    const indexRows = await harness.prisma.$queryRaw<
      Array<{ indexname: string }>
    >`
      SELECT indexname FROM pg_indexes
      WHERE tablename = 'KnowledgeChunk'
        AND indexname = 'KnowledgeChunk_embedding_hnsw_idx'
    `;
    expect(indexRows).toHaveLength(1);

    const columns = await harness.prisma.$queryRaw<
      Array<{ is_nullable: string; udt_name: string }>
    >`
      SELECT is_nullable, udt_name
      FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = 'KnowledgeChunk'
        AND column_name = 'embedding'
    `;
    expect(columns).toEqual([{ is_nullable: 'NO', udt_name: 'vector' }]);
  });

  it('stores vector components that stringify in scientific notation', async () => {
    const harness = createHarness();
    const { document } = await seedDocument(harness);
    await harness.ingestionService.ingestDocument(BISTRO, document.id);

    const ingestion = await harness.ingestionRepository.findIngestion(
      BISTRO,
      document.id,
    );
    expect(ingestion).not.toBeNull();

    // Real normalized embeddings routinely contain tiny components such as
    // 1e-7, which JavaScript renders in exponential form. pgvector must parse
    // the literal our repository builds from them.
    const vector = Array.from({ length: 1536 }, () => 0);
    vector[0] = 1e-7;
    vector[1] = 0.5;

    await harness.ingestionRepository.activateIngestion({
      restaurantId: BISTRO,
      documentId: document.id,
      ingestionId: ingestion?.id ?? '',
      expectedVersion: 1,
      expectedContent: document.content,
      contentHash: 'tiny',
      pipelineConfigHash: 'tiny',
      embeddingModel: 'test-embedding-model',
      embeddingDimensions: 1536,
      chunks: [{ index: 0, content: 'tiny content', contentHash: 'tiny' }],
      embeddings: [vector],
      title: document.title,
      source: document.source,
      categoryId: document.categoryId,
      metadata: document.metadata,
      processedAt: new Date(),
    });

    const rows = await harness.prisma.$queryRaw<Array<{ text: string }>>`
      SELECT "embedding"::text AS text
      FROM "KnowledgeChunk"
      WHERE "restaurantId" = ${BISTRO}
        AND "documentId" = ${document.id}
        AND "version" = 2
    `;
    expect(rows).toHaveLength(1);
    const row = rows[0];
    if (row === undefined) {
      throw new Error('Expected one persisted chunk');
    }

    const values = JSON.parse(row.text) as number[];
    expect(values[0]).toBeCloseTo(1e-7, 12);
    expect(values[1]).toBeCloseTo(0.5, 12);
  });

  it('skips unchanged content but refreshes metadata snapshots', async () => {
    const harness = createHarness();
    const { document } = await seedDocument(harness);
    await harness.ingestionService.ingestDocument(BISTRO, document.id);

    await harness.knowledgeService.updateDocument(BISTRO, document.id, {
      title: 'Updated reservation policy',
      source: 'Updated handbook',
    });

    const result = await harness.ingestionService.ingestDocument(
      BISTRO,
      document.id,
    );

    expect(result.outcome).toBe('SKIPPED');
    expect(result.version).toBe(1);
    expect(harness.embedding.embedTexts).toHaveBeenCalledTimes(1);

    const chunks = await harness.ingestionService.listChunks(
      BISTRO,
      document.id,
    );
    expect(chunks[0]).toMatchObject({
      title: 'Updated reservation policy',
      source: 'Updated handbook',
    });
  });

  it('activates a new version and retires the old chunks', async () => {
    const harness = createHarness();
    const { document } = await seedDocument(harness);
    await harness.ingestionService.ingestDocument(BISTRO, document.id);

    await harness.knowledgeService.updateDocument(BISTRO, document.id, {
      content: longContent('Updated reservation policy'),
    });

    const result = await harness.ingestionService.ingestDocument(
      BISTRO,
      document.id,
    );

    expect(result).toMatchObject({ outcome: 'INGESTED', version: 2 });
    const chunks = await harness.ingestionService.listChunks(
      BISTRO,
      document.id,
    );
    expect(chunks.every((chunk) => chunk.version === 2)).toBe(true);
    expect(chunks).toHaveLength(result.chunkCount);
  });

  it('keeps the previous version active when a reprocessing attempt fails', async () => {
    const embedding = makeEmbeddingService();
    const harness = createHarness(embedding);
    const { document } = await seedDocument(harness);
    await harness.ingestionService.ingestDocument(BISTRO, document.id);

    await harness.knowledgeService.updateDocument(BISTRO, document.id, {
      content: longContent('Changed reservation policy'),
    });

    embedding.embedTexts.mockRejectedValueOnce(
      new IngestionError('INGESTION_EMBEDDING_FAILED'),
    );

    await expect(
      harness.ingestionService.ingestDocument(BISTRO, document.id),
    ).rejects.toMatchObject({ code: 'INGESTION_EMBEDDING_FAILED' });

    const status = await harness.ingestionService.getStatus(
      BISTRO,
      document.id,
    );
    expect(status).toMatchObject({
      status: 'FAILED',
      version: 1,
      lastErrorCode: 'INGESTION_EMBEDDING_FAILED',
    });

    const chunks = await harness.ingestionService.listChunks(
      BISTRO,
      document.id,
    );
    expect(chunks.every((chunk) => chunk.version === 1)).toBe(true);

    const retry = await harness.ingestionService.ingestDocument(
      BISTRO,
      document.id,
    );
    expect(retry).toMatchObject({ outcome: 'INGESTED', version: 2 });
  });

  it('prevents concurrent ingestion of the same document', async () => {
    let releaseEmbedding: () => void = () => undefined;
    const embeddingGate = new Promise<void>((resolve) => {
      releaseEmbedding = resolve;
    });
    let signalStarted: () => void = () => undefined;
    const embeddingStarted = new Promise<void>((resolve) => {
      signalStarted = resolve;
    });

    const embedding: TestEmbedding = {
      model: 'test-embedding-model',
      dimensions: 1536,
      embedTexts: vi.fn(async (texts: readonly string[]) => {
        signalStarted();
        await embeddingGate;
        return texts.map(() => unitVector());
      }),
    };

    const harness = createHarness(embedding);
    const { document } = await seedDocument(harness);

    const first = harness.ingestionService.ingestDocument(
      BISTRO,
      document.id,
    );
    await embeddingStarted;

    await expect(
      harness.ingestionService.ingestDocument(BISTRO, document.id),
    ).rejects.toMatchObject({ code: 'INGESTION_ALREADY_RUNNING' });

    releaseEmbedding();
    await expect(first).resolves.toMatchObject({
      outcome: 'INGESTED',
      version: 1,
    });
  });

  it('scopes documents, categories, and chunks to the restaurant', async () => {
    const harness = createHarness();
    const bistro = await seedDocument(harness, BISTRO);
    const garden = await seedDocument(harness, GARDEN, {
      key: 'garden_policy',
      title: 'Garden policy',
    });

    await harness.ingestionService.ingestDocument(BISTRO, bistro.document.id);

    await expect(
      harness.ingestionService.ingestDocument(GARDEN, bistro.document.id),
    ).rejects.toMatchObject({ code: 'KNOWLEDGE_DOCUMENT_NOT_FOUND' });
    await expect(
      harness.ingestionService.getStatus(GARDEN, bistro.document.id),
    ).rejects.toMatchObject({ code: 'KNOWLEDGE_DOCUMENT_NOT_FOUND' });
    await expect(
      harness.ingestionService.listChunks(GARDEN, bistro.document.id),
    ).rejects.toMatchObject({ code: 'KNOWLEDGE_DOCUMENT_NOT_FOUND' });

    const ingestion = await harness.ingestionRepository.findIngestion(
      BISTRO,
      bistro.document.id,
    );
    expect(ingestion).not.toBeNull();

    const before = await harness.prisma.knowledgeChunk.count();

    await expect(
      harness.prisma.$executeRaw`
        INSERT INTO "KnowledgeChunk" (
          "id", "restaurantId", "documentId", "ingestionId", "version",
          "chunkIndex", "categoryId", "title", "source", "content",
          "contentHash", "metadata", "embedding", "createdAt"
        ) VALUES (
          ${`chk_${randomUUID()}`}, ${BISTRO}, ${bistro.document.id},
          ${ingestion?.id ?? ''}, 99, 0, ${garden.category.id},
          'Cross tenant', NULL, 'Cross tenant content', 'hash', NULL,
          ${rawVectorLiteral(unitVector())}::vector, NOW()
        )
      `,
    ).rejects.toThrow();

    expect(await harness.prisma.knowledgeChunk.count()).toBe(before);
  });

  it('enforces unique chunk positions and rejects wrong vector dimensions', async () => {
    const harness = createHarness();
    const { document } = await seedDocument(harness);
    await harness.ingestionService.ingestDocument(BISTRO, document.id);

    const ingestion = await harness.ingestionRepository.findIngestion(
      BISTRO,
      document.id,
    );
    expect(ingestion).not.toBeNull();

    await expect(
      harness.prisma.$executeRaw`
        INSERT INTO "KnowledgeChunk" (
          "id", "restaurantId", "documentId", "ingestionId", "version",
          "chunkIndex", "categoryId", "title", "source", "content",
          "contentHash", "metadata", "embedding", "createdAt"
        ) VALUES (
          ${`chk_${randomUUID()}`}, ${BISTRO}, ${document.id},
          ${ingestion?.id ?? ''}, 1, 0, ${document.categoryId},
          'Duplicate', NULL, 'Duplicate content', 'hash', NULL,
          ${rawVectorLiteral(unitVector())}::vector, NOW()
        )
      `,
    ).rejects.toThrow();

    await expect(
      harness.prisma.$executeRaw`
        INSERT INTO "KnowledgeChunk" (
          "id", "restaurantId", "documentId", "ingestionId", "version",
          "chunkIndex", "categoryId", "title", "source", "content",
          "contentHash", "metadata", "embedding", "createdAt"
        ) VALUES (
          ${`chk_${randomUUID()}`}, ${BISTRO}, ${document.id},
          ${ingestion?.id ?? ''}, 1, 999, ${document.categoryId},
          'Wrong dimensions', NULL, 'Wrong dimensions', 'hash', NULL,
          ${'[1,0,0]'}::vector, NOW()
        )
      `,
    ).rejects.toThrow();
  });

  it('reports the ingestion status for an unprocessed document', async () => {
    const harness = createHarness();
    const { document } = await seedDocument(harness);

    await expect(
      harness.ingestionService.getStatus(BISTRO, document.id),
    ).resolves.toMatchObject({
      status: 'PENDING',
      version: 0,
      chunkCount: 0,
      embeddingModel: null,
    });
  });

  it('cascades chunks and ingestion rows when a document is deleted', async () => {
    const harness = createHarness();
    const { document } = await seedDocument(harness);
    await harness.ingestionService.ingestDocument(BISTRO, document.id);

    expect(
      await harness.prisma.knowledgeChunk.count({
        where: { documentId: document.id },
      }),
    ).toBeGreaterThan(0);
    expect(
      await harness.prisma.knowledgeDocumentIngestion.count({
        where: { documentId: document.id },
      }),
    ).toBe(1);

    await harness.knowledgeService.deleteDocument(BISTRO, document.id);

    expect(
      await harness.prisma.knowledgeChunk.count({
        where: { documentId: document.id },
      }),
    ).toBe(0);
    expect(
      await harness.prisma.knowledgeDocumentIngestion.count({
        where: { documentId: document.id },
      }),
    ).toBe(0);
  });

  it('rejects a stale activation without leaving partial chunks', async () => {
    const harness = createHarness();
    const { document } = await seedDocument(harness);
    await harness.ingestionService.ingestDocument(BISTRO, document.id);

    const ingestion = await harness.ingestionRepository.findIngestion(
      BISTRO,
      document.id,
    );
    expect(ingestion).not.toBeNull();
    const before = await harness.prisma.knowledgeChunk.count();

    await expect(
      harness.ingestionRepository.activateIngestion({
        restaurantId: BISTRO,
        documentId: document.id,
        ingestionId: ingestion?.id ?? '',
        expectedVersion: 0,
        expectedContent: document.content,
        contentHash: 'stale',
        pipelineConfigHash: 'stale',
        embeddingModel: 'test-embedding-model',
        embeddingDimensions: 1536,
        chunks: [
          {
            index: 0,
            content: 'stale content',
            contentHash: 'stale',
          },
        ],
        embeddings: [unitVector()],
        title: document.title,
        source: document.source,
        categoryId: document.categoryId,
        metadata: document.metadata,
        processedAt: new Date(),
      }),
    ).rejects.toMatchObject({ code: 'INGESTION_VERSION_CONFLICT' });

    expect(await harness.prisma.knowledgeChunk.count()).toBe(before);
    expect(
      (await harness.ingestionRepository.findIngestion(BISTRO, document.id))
        ?.version,
    ).toBe(1);
  });
});
