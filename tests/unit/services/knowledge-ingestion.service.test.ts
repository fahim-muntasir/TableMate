import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '../../../src/domain/errors.js';
import {
  IngestionError,
  KNOWLEDGE_EMBEDDING_DIMENSIONS,
  type IngestionErrorCode,
} from '../../../src/domain/ingestion.js';
import type {
  KnowledgeChunkRecord,
  KnowledgeDocumentIngestionRecord,
  KnowledgeIngestionRepository,
} from '../../../src/repositories/knowledge-ingestion.repository.js';
import type {
  KnowledgeDocumentRecord,
  KnowledgeRepository,
} from '../../../src/repositories/knowledge.repository.js';
import type { EmbeddingService } from '../../../src/services/embedding.service.js';
import { createKnowledgeIngestionService } from '../../../src/services/knowledge-ingestion.service.js';

const BASE_TIME = new Date('2026-12-08T10:00:00.000Z');
const BASE_MS = BASE_TIME.getTime();

function makeDocument(
  overrides: Partial<KnowledgeDocumentRecord> = {},
): KnowledgeDocumentRecord {
  return {
    id: 'doc_policies',
    restaurantId: 'tablemate_bistro',
    categoryId: 'cat_general',
    key: 'policies',
    title: 'House policies',
    content: 'Reservations are held for fifteen minutes. Walk-ins are welcome.',
    description: null,
    source: 'handbook',
    metadata: { language: 'en' },
    status: 'PUBLISHED',
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

function unitVector(): number[] {
  return Array.from({ length: KNOWLEDGE_EMBEDDING_DIMENSIONS }, (_, index) =>
    index === 0 ? 1 : 0,
  );
}

function makeEmbeddingService(
  overrides: Partial<EmbeddingService> = {},
): EmbeddingService {
  return {
    model: 'gemini-embedding-001',
    dimensions: KNOWLEDGE_EMBEDDING_DIMENSIONS,
    embedTexts: vi.fn(async (texts: readonly string[]) =>
      texts.map(() => unitVector()),
    ),
    ...overrides,
  };
}

function makeKnowledgeRepository(
  getDocument: () => KnowledgeDocumentRecord | null,
): KnowledgeRepository {
  const unused = async (): Promise<never> => {
    throw new Error('Not used by ingestion tests');
  };

  return {
    findCategory: async () => null,
    findCategoryByKey: async () => null,
    listCategories: async () => [],
    upsertCategory: unused,
    createDocument: unused,
    upsertDocument: unused,
    findDocument: async (restaurantId, documentId) => {
      const document = getDocument();
      return document !== null &&
        document.restaurantId === restaurantId &&
        document.id === documentId
        ? document
        : null;
    },
    updateDocument: async () => null,
    deleteDocument: async () => false,
    listDocuments: async () => ({ documents: [], total: 0 }),
  };
}

interface FakeIngestionState {
  record: KnowledgeDocumentIngestionRecord | null;
  chunks: KnowledgeChunkRecord[];
}

interface FakeIngestionRepositoryOptions {
  readonly activateError?: Error;
}

function makeIngestionRepository(
  state: FakeIngestionState,
  options: FakeIngestionRepositoryOptions = {},
): KnowledgeIngestionRepository {
  let ingestionSequence = 0;

  function requireRecord(): KnowledgeDocumentIngestionRecord {
    if (state.record === null) {
      throw new Error('Ingestion record is missing');
    }
    return state.record;
  }

  return {
    async ensureIngestion(restaurantId, documentId) {
      if (state.record === null) {
        ingestionSequence += 1;
        state.record = {
          id: `ing_${ingestionSequence}`,
          restaurantId,
          documentId,
          status: 'PENDING',
          version: 0,
          contentHash: null,
          embeddingModel: null,
          embeddingDimensions: null,
          pipelineConfigHash: null,
          chunkCount: 0,
          attemptCount: 0,
          lastProcessedAt: null,
          lastErrorCode: null,
          lastErrorAt: null,
          createdAt: BASE_TIME,
          updatedAt: BASE_TIME,
        };
      }
      return requireRecord();
    },

    async findIngestion(restaurantId, documentId) {
      return state.record !== null &&
        state.record.restaurantId === restaurantId &&
        state.record.documentId === documentId
        ? state.record
        : null;
    },

    async markProcessing(_restaurantId, _documentId, staleBefore) {
      const record = requireRecord();
      if (
        record.status === 'PROCESSING' &&
        record.updatedAt.getTime() >= staleBefore.getTime()
      ) {
        return false;
      }

      state.record = {
        ...record,
        status: 'PROCESSING',
        attemptCount: record.attemptCount + 1,
        lastErrorCode: null,
        lastErrorAt: null,
      };
      return true;
    },

    async markFailed(
      restaurantId,
      documentId,
      ingestionId,
      errorCode,
      at,
    ) {
      const record = requireRecord();
      if (
        record.id !== ingestionId ||
        record.restaurantId !== restaurantId ||
        record.documentId !== documentId
      ) {
        throw new Error('Unexpected ingestion scope');
      }
      state.record = {
        ...record,
        status: 'FAILED',
        lastErrorCode: errorCode,
        lastErrorAt: at,
      };
    },

    async activateIngestion(input) {
      if (options.activateError !== undefined) {
        throw options.activateError;
      }

      const record = requireRecord();
      if (record.version !== input.expectedVersion) {
        throw new IngestionError('INGESTION_VERSION_CONFLICT');
      }

      const nextVersion = record.version + 1;
      for (const [position, chunk] of input.chunks.entries()) {
        state.chunks.push({
          id: `chk_${nextVersion}_${position}`,
          restaurantId: input.restaurantId,
          documentId: input.documentId,
          ingestionId: input.ingestionId,
          version: nextVersion,
          chunkIndex: chunk.index,
          categoryId: input.categoryId,
          title: input.title,
          source: input.source,
          content: chunk.content,
          contentHash: chunk.contentHash,
          metadata: input.metadata,
          createdAt: input.processedAt,
        });
      }

      state.record = {
        ...record,
        status: 'COMPLETED',
        version: nextVersion,
        contentHash: input.contentHash,
        embeddingModel: input.embeddingModel,
        embeddingDimensions: input.embeddingDimensions,
        pipelineConfigHash: input.pipelineConfigHash,
        chunkCount: input.chunks.length,
        lastProcessedAt: input.processedAt,
        lastErrorCode: null,
        lastErrorAt: null,
      };

      for (let index = state.chunks.length - 1; index >= 0; index -= 1) {
        if ((state.chunks[index]?.version ?? 0) < nextVersion) {
          state.chunks.splice(index, 1);
        }
      }

      return { version: nextVersion, chunkCount: input.chunks.length };
    },

    async refreshChunkSnapshots(restaurantId, documentId, version, snapshot) {
      for (const chunk of state.chunks) {
        if (
          chunk.restaurantId === restaurantId &&
          chunk.documentId === documentId &&
          chunk.version === version
        ) {
          Object.assign(chunk, snapshot);
        }
      }
    },

    async listChunks(restaurantId, documentId, version) {
      return state.chunks.filter(
        (chunk) =>
          chunk.restaurantId === restaurantId &&
          chunk.documentId === documentId &&
          (version === undefined || chunk.version === version),
      );
    },
  };
}

function createHarness(options: {
  document?: KnowledgeDocumentRecord;
  embedding?: EmbeddingService;
  activateError?: Error;
  staleProcessingMs?: number;
} = {}) {
  let document = options.document ?? makeDocument();
  const state: FakeIngestionState = { record: null, chunks: [] };
  const embedding = options.embedding ?? makeEmbeddingService();
  const repository = makeIngestionRepository(state, {
    ...(options.activateError === undefined
      ? {}
      : { activateError: options.activateError }),
  });

  const service = createKnowledgeIngestionService({
    knowledgeRepository: makeKnowledgeRepository(() => document),
    ingestionRepository: repository,
    embeddingService: embedding,
    staleProcessingMs: options.staleProcessingMs ?? 15 * 60 * 1_000,
    now: () => BASE_TIME,
  });

  return {
    service,
    state,
    embedding,
    replaceDocument(next: KnowledgeDocumentRecord) {
      document = next;
    },
    currentDocument: () => document,
  };
}

function expectCode(run: () => Promise<unknown>, code: IngestionErrorCode) {
  return run().then(
    () => {
      throw new Error('Expected an IngestionError');
    },
    (error: unknown) => {
      expect(error).toBeInstanceOf(IngestionError);
      expect((error as IngestionError).code).toBe(code);
    },
  );
}

describe('knowledge ingestion service', () => {
  it('ingests a published document and stores chunk snapshots', async () => {
    const harness = createHarness();

    const result = await harness.service.ingestDocument(
      'tablemate_bistro',
      'doc_policies',
    );

    expect(result).toMatchObject({
      outcome: 'INGESTED',
      version: 1,
      chunkCount: 1,
    });
    expect(harness.embedding.embedTexts).toHaveBeenCalledOnce();
    expect(harness.state.record).toMatchObject({
      status: 'COMPLETED',
      version: 1,
      chunkCount: 1,
      attemptCount: 1,
      embeddingModel: 'gemini-embedding-001',
      embeddingDimensions: KNOWLEDGE_EMBEDDING_DIMENSIONS,
    });
    expect(harness.state.chunks[0]).toMatchObject({
      restaurantId: 'tablemate_bistro',
      documentId: 'doc_policies',
      categoryId: 'cat_general',
      title: 'House policies',
      source: 'handbook',
      metadata: { language: 'en' },
      version: 1,
    });
  });

  it('skips unchanged content without another embedding call', async () => {
    const harness = createHarness();
    await harness.service.ingestDocument('tablemate_bistro', 'doc_policies');

    const result = await harness.service.ingestDocument(
      'tablemate_bistro',
      'doc_policies',
    );

    expect(result.outcome).toBe('SKIPPED');
    expect(result.version).toBe(1);
    expect(harness.embedding.embedTexts).toHaveBeenCalledTimes(1);
    expect(harness.state.record?.attemptCount).toBe(1);
  });

  it('reprocesses changed content and retires the previous version', async () => {
    const harness = createHarness();
    await harness.service.ingestDocument('tablemate_bistro', 'doc_policies');

    harness.replaceDocument(
      makeDocument({
        content: 'Updated policy. Reservations are held for twenty minutes.',
      }),
    );

    const result = await harness.service.ingestDocument(
      'tablemate_bistro',
      'doc_policies',
    );

    expect(result).toMatchObject({ outcome: 'INGESTED', version: 2 });
    expect(harness.embedding.embedTexts).toHaveBeenCalledTimes(2);
    expect(harness.state.chunks.every((chunk) => chunk.version === 2)).toBe(
      true,
    );
  });

  it('re-embeds unchanged content when forced', async () => {
    const harness = createHarness();
    await harness.service.ingestDocument('tablemate_bistro', 'doc_policies');

    const result = await harness.service.ingestDocument(
      'tablemate_bistro',
      'doc_policies',
      { force: true },
    );

    expect(result).toMatchObject({ outcome: 'INGESTED', version: 2 });
    expect(harness.embedding.embedTexts).toHaveBeenCalledTimes(2);
  });

  it('retries after a failed forced re-embedding instead of skipping', async () => {
    const harness = createHarness();
    await harness.service.ingestDocument('tablemate_bistro', 'doc_policies');

    const failingEmbedding = makeEmbeddingService({
      embedTexts: vi.fn(async () => {
        throw new IngestionError('INGESTION_EMBEDDING_FAILED');
      }),
    });
    const failingService = createKnowledgeIngestionService({
      knowledgeRepository: makeKnowledgeRepository(() => harness.currentDocument()),
      ingestionRepository: makeIngestionRepository(harness.state),
      embeddingService: failingEmbedding,
      now: () => BASE_TIME,
    });

    await expectCode(
      () =>
        failingService.ingestDocument('tablemate_bistro', 'doc_policies', {
          force: true,
        }),
      'INGESTION_EMBEDDING_FAILED',
    );

    const result = await harness.service.ingestDocument(
      'tablemate_bistro',
      'doc_policies',
    );

    expect(result).toMatchObject({ outcome: 'INGESTED', version: 2 });
    expect(harness.embedding.embedTexts).toHaveBeenCalledTimes(2);
  });

  it('reprocesses when the embedding configuration changes', async () => {
    const embedding = makeEmbeddingService();
    const harness = createHarness({ embedding });
    await harness.service.ingestDocument('tablemate_bistro', 'doc_policies');

    const changedService = createKnowledgeIngestionService({
      knowledgeRepository: makeKnowledgeRepository(() => harness.currentDocument()),
      ingestionRepository: makeIngestionRepository(harness.state),
      embeddingService: makeEmbeddingService({ model: 'another-embedding-model' }),
      now: () => BASE_TIME,
    });

    const result = await changedService.ingestDocument(
      'tablemate_bistro',
      'doc_policies',
    );

    expect(result).toMatchObject({ outcome: 'INGESTED', version: 2 });
    expect(harness.state.record?.embeddingModel).toBe(
      'another-embedding-model',
    );
  });

  it('refreshes snapshots on skip without re-embedding', async () => {
    const harness = createHarness();
    await harness.service.ingestDocument('tablemate_bistro', 'doc_policies');

    harness.replaceDocument(
      makeDocument({ title: 'Updated title', source: 'updated-source' }),
    );

    await harness.service.ingestDocument('tablemate_bistro', 'doc_policies');

    expect(harness.embedding.embedTexts).toHaveBeenCalledTimes(1);
    expect(harness.state.chunks[0]).toMatchObject({
      title: 'Updated title',
      source: 'updated-source',
    });
  });

  it('rejects unpublished documents', async () => {
    const harness = createHarness({
      document: makeDocument({ status: 'DRAFT' }),
    });

    await expectCode(
      () =>
        harness.service.ingestDocument('tablemate_bistro', 'doc_policies'),
      'INGESTION_DOCUMENT_NOT_PUBLISHED',
    );
    expect(harness.embedding.embedTexts).not.toHaveBeenCalled();
  });

  it('rejects documents that are empty after normalization', async () => {
    const harness = createHarness({
      document: makeDocument({ content: ' \r\n\t ' }),
    });

    await expectCode(
      () =>
        harness.service.ingestDocument('tablemate_bistro', 'doc_policies'),
      'INGESTION_EMPTY_CONTENT',
    );
  });

  it('rejects a document that is already being processed', async () => {
    const harness = createHarness();
    harness.state.record = {
      id: 'ing_existing',
      restaurantId: 'tablemate_bistro',
      documentId: 'doc_policies',
      status: 'PROCESSING',
      version: 0,
      contentHash: null,
      embeddingModel: null,
      embeddingDimensions: null,
      pipelineConfigHash: null,
      chunkCount: 0,
      attemptCount: 1,
      lastProcessedAt: null,
      lastErrorCode: null,
      lastErrorAt: null,
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME,
    };

    await expectCode(
      () =>
        harness.service.ingestDocument('tablemate_bistro', 'doc_policies'),
      'INGESTION_ALREADY_RUNNING',
    );
    expect(harness.embedding.embedTexts).not.toHaveBeenCalled();
  });

  it('marks a failed attempt without deactivating the previous version', async () => {
    const harness = createHarness();
    await harness.service.ingestDocument('tablemate_bistro', 'doc_policies');

    harness.replaceDocument(
      makeDocument({ content: 'Changed content that will fail to embed.' }),
    );
    const failingEmbedding = makeEmbeddingService({
      embedTexts: vi.fn(async () => {
        throw new IngestionError('INGESTION_EMBEDDING_FAILED');
      }),
    });
    const failingService = createKnowledgeIngestionService({
      knowledgeRepository: makeKnowledgeRepository(() => harness.currentDocument()),
      ingestionRepository: makeIngestionRepository(harness.state),
      embeddingService: failingEmbedding,
      now: () => BASE_TIME,
    });

    await expectCode(
      () => failingService.ingestDocument('tablemate_bistro', 'doc_policies'),
      'INGESTION_EMBEDDING_FAILED',
    );

    expect(harness.state.record).toMatchObject({
      status: 'FAILED',
      version: 1,
      lastErrorCode: 'INGESTION_EMBEDDING_FAILED',
    });
    expect(harness.state.chunks.every((chunk) => chunk.version === 1)).toBe(
      true,
    );

    const retry = await harness.service.ingestDocument(
      'tablemate_bistro',
      'doc_policies',
    );
    expect(retry).toMatchObject({ outcome: 'INGESTED', version: 2 });
  });

  it('does not activate when the active version changes concurrently', async () => {
    const harness = createHarness({
      activateError: new IngestionError('INGESTION_VERSION_CONFLICT'),
    });

    await expectCode(
      () =>
        harness.service.ingestDocument('tablemate_bistro', 'doc_policies'),
      'INGESTION_VERSION_CONFLICT',
    );

    expect(harness.state.record).toMatchObject({
      status: 'FAILED',
      version: 0,
      lastErrorCode: 'INGESTION_VERSION_CONFLICT',
    });
    expect(harness.state.chunks).toHaveLength(0);
  });

  it('rejects foreign or missing documents', async () => {
    const harness = createHarness();

    await expect(
      harness.service.ingestDocument('spice_garden', 'doc_policies'),
    ).rejects.toMatchObject({ code: 'KNOWLEDGE_DOCUMENT_NOT_FOUND' });
    expect(harness.embedding.embedTexts).not.toHaveBeenCalled();
  });

  it('validates restaurant and document IDs', async () => {
    const harness = createHarness();

    await expect(
      harness.service.ingestDocument('not a slug', 'doc_policies'),
    ).rejects.toBeInstanceOf(DomainError);
    await expect(
      harness.service.ingestDocument('tablemate_bistro', ''),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it('reports PENDING before the first ingestion and status afterwards', async () => {
    const harness = createHarness();

    await expect(
      harness.service.getStatus('tablemate_bistro', 'doc_policies'),
    ).resolves.toMatchObject({
      status: 'PENDING',
      version: 0,
      chunkCount: 0,
    });

    await harness.service.ingestDocument('tablemate_bistro', 'doc_policies');

    await expect(
      harness.service.getStatus('tablemate_bistro', 'doc_policies'),
    ).resolves.toMatchObject({
      status: 'COMPLETED',
      version: 1,
      chunkCount: 1,
      attemptCount: 1,
    });
  });

  it('lists chunks scoped to the document and version', async () => {
    const harness = createHarness();
    await harness.service.ingestDocument('tablemate_bistro', 'doc_policies');

    await expect(
      harness.service.listChunks('tablemate_bistro', 'doc_policies'),
    ).resolves.toHaveLength(1);
    await expect(
      harness.service.listChunks('tablemate_bistro', 'doc_policies', 99),
    ).resolves.toHaveLength(0);
  });
});
