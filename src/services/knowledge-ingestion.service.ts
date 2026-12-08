import { createHash } from 'node:crypto';
import { DatabaseError } from '../db/errors.js';
import { DomainError } from '../domain/errors.js';
import {
  DEFAULT_CHUNKING_OPTIONS,
  EMBEDDING_TASK_TYPE,
  IngestionError,
  KNOWLEDGE_EMBEDDING_DIMENSIONS,
  chunkingOptionsSchema,
  type ChunkingOptions,
  type KnowledgeIngestionResult,
  type KnowledgeIngestionStatusSummary,
} from '../domain/ingestion.js';
import {
  knowledgeMetadataSchema,
  knowledgeRecordIdSchema,
  restaurantIdSchema,
  type KnowledgeMetadata,
} from '../domain/knowledge.js';
import type { Logger } from '../logging/logger.js';
import type {
  KnowledgeChunkRecord,
  KnowledgeDocumentIngestionRecord,
  KnowledgeIngestionRepository,
} from '../repositories/knowledge-ingestion.repository.js';
import type {
  KnowledgeDocumentRecord,
  KnowledgeRepository,
} from '../repositories/knowledge.repository.js';
import {
  chunkKnowledgeText,
  normalizeKnowledgeContent,
} from './chunking.service.js';
import type { EmbeddingService } from './embedding.service.js';
import { parseInput } from './knowledge-validation.js';

const DEFAULT_STALE_PROCESSING_MS = 15 * 60 * 1_000;

export interface IngestDocumentOptions {
  readonly force?: boolean;
}

export interface KnowledgeIngestionService {
  ingestDocument(
    restaurantId: string,
    documentId: string,
    options?: IngestDocumentOptions,
  ): Promise<KnowledgeIngestionResult>;
  getStatus(
    restaurantId: string,
    documentId: string,
  ): Promise<KnowledgeIngestionStatusSummary>;
  listChunks(
    restaurantId: string,
    documentId: string,
    version?: number,
  ): Promise<readonly KnowledgeChunkRecord[]>;
}

export interface KnowledgeIngestionServiceOptions {
  readonly knowledgeRepository: KnowledgeRepository;
  readonly ingestionRepository: KnowledgeIngestionRepository;
  readonly embeddingService: EmbeddingService;
  readonly chunkingOptions?: ChunkingOptions;
  readonly staleProcessingMs?: number;
  readonly now?: () => Date;
  readonly logger?: Logger;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function validatedMetadata(value: unknown): KnowledgeMetadata | null {
  if (value === null || value === undefined) {
    return null;
  }

  const parsed = knowledgeMetadataSchema.safeParse(value);
  if (!parsed.success) {
    throw new DatabaseError();
  }

  return parsed.data;
}

export function createKnowledgeIngestionService({
  knowledgeRepository,
  ingestionRepository,
  embeddingService,
  chunkingOptions,
  staleProcessingMs = DEFAULT_STALE_PROCESSING_MS,
  now = () => new Date(),
  logger,
}: KnowledgeIngestionServiceOptions): KnowledgeIngestionService {
  const parsedChunking = chunkingOptionsSchema.safeParse(
    chunkingOptions ?? DEFAULT_CHUNKING_OPTIONS,
  );
  if (!parsedChunking.success) {
    throw new IngestionError('INGESTION_INVALID_INPUT');
  }
  const chunking = parsedChunking.data;

  if (embeddingService.dimensions !== KNOWLEDGE_EMBEDDING_DIMENSIONS) {
    throw new IngestionError('INGESTION_INVALID_INPUT');
  }

  // Any change to normalization, chunking, model, dimensions, or task type
  // changes this hash and forces an explicit re-embedding even when the
  // document content is unchanged.
  const pipelineConfigHash = sha256(
    JSON.stringify({
      normalizationVersion: chunking.normalizationVersion,
      chunking: {
        maxCharacters: chunking.maxCharacters,
        overlapCharacters: chunking.overlapCharacters,
      },
      embedding: {
        model: embeddingService.model,
        dimensions: embeddingService.dimensions,
        taskType: EMBEDDING_TASK_TYPE,
      },
    }),
  );

  function parseRestaurantId(restaurantId: string): string {
    return parseInput(restaurantIdSchema, restaurantId, 'Invalid restaurant id');
  }

  function parseDocumentId(documentId: string): string {
    return parseInput(
      knowledgeRecordIdSchema,
      documentId,
      'Invalid knowledge document id',
    );
  }

  async function requireDocument(
    restaurantId: string,
    documentId: string,
  ): Promise<KnowledgeDocumentRecord> {
    const document = await knowledgeRepository.findDocument(
      restaurantId,
      documentId,
    );
    if (document === null) {
      throw new DomainError('KNOWLEDGE_DOCUMENT_NOT_FOUND');
    }

    return document;
  }

  function snapshotFor(document: KnowledgeDocumentRecord) {
    return {
      title: document.title,
      source: document.source,
      categoryId: document.categoryId,
      metadata: validatedMetadata(document.metadata),
    };
  }

  async function markFailedQuietly(
    ingestion: KnowledgeDocumentIngestionRecord,
    code: string,
    restaurantId: string,
    documentId: string,
  ): Promise<void> {
    try {
      await ingestionRepository.markFailed(
        restaurantId,
        documentId,
        ingestion.id,
        code,
        now(),
      );
    } catch {
      logger?.warn('knowledge.ingestion.failed_state_not_persisted', {
        restaurantId,
        documentId,
        code,
      });
    }
  }

  return {
    async ingestDocument(restaurantId, documentId, options) {
      const id = parseRestaurantId(restaurantId);
      const parsedDocumentId = parseDocumentId(documentId);
      const document = await requireDocument(id, parsedDocumentId);

      if (document.status !== 'PUBLISHED') {
        throw new IngestionError('INGESTION_DOCUMENT_NOT_PUBLISHED');
      }

      const normalized = normalizeKnowledgeContent(document.content);
      if (normalized.length === 0) {
        throw new IngestionError('INGESTION_EMPTY_CONTENT');
      }

      const contentHash = sha256(normalized);
      const ingestion = await ingestionRepository.ensureIngestion(
        id,
        parsedDocumentId,
      );

      // A failed attempt keeps the previous version active, so only a
      // COMPLETED record proves the current chunk set was produced from this
      // exact content and pipeline configuration.
      const activeMatches =
        ingestion.status === 'COMPLETED' &&
        ingestion.version > 0 &&
        ingestion.contentHash === contentHash &&
        ingestion.pipelineConfigHash === pipelineConfigHash &&
        ingestion.embeddingModel === embeddingService.model &&
        ingestion.embeddingDimensions === embeddingService.dimensions;

      if (options?.force !== true && activeMatches) {
        // Metadata and ownership labels can change without changing content;
        // refresh the snapshot without paying for embeddings.
        await ingestionRepository.refreshChunkSnapshots(
          id,
          parsedDocumentId,
          ingestion.version,
          snapshotFor(document),
        );

        logger?.debug('knowledge.ingestion.skipped', {
          restaurantId: id,
          documentId: parsedDocumentId,
          version: ingestion.version,
        });

        return {
          outcome: 'SKIPPED',
          documentId: parsedDocumentId,
          version: ingestion.version,
          chunkCount: ingestion.chunkCount,
          embeddingModel: embeddingService.model,
          embeddingDimensions: embeddingService.dimensions,
          lastProcessedAt: ingestion.lastProcessedAt,
        };
      }

      const staleBefore = new Date(now().getTime() - staleProcessingMs);
      const started = await ingestionRepository.markProcessing(
        id,
        parsedDocumentId,
        staleBefore,
      );
      if (!started) {
        throw new IngestionError('INGESTION_ALREADY_RUNNING');
      }

      const current = await ingestionRepository.findIngestion(
        id,
        parsedDocumentId,
      );
      if (current === null) {
        throw new DomainError('KNOWLEDGE_DOCUMENT_NOT_FOUND');
      }

      try {
        const chunks = chunkKnowledgeText(normalized, chunking);
        if (chunks.length === 0) {
          throw new IngestionError('INGESTION_EMPTY_CONTENT');
        }

        const embeddings = await embeddingService.embedTexts(
          chunks.map((chunk) => chunk.content),
        );
        const processedAt = now();
        const activated = await ingestionRepository.activateIngestion({
          restaurantId: id,
          documentId: parsedDocumentId,
          ingestionId: current.id,
          expectedVersion: current.version,
          expectedContent: document.content,
          contentHash,
          pipelineConfigHash,
          embeddingModel: embeddingService.model,
          embeddingDimensions: embeddingService.dimensions,
          chunks: chunks.map((chunk) => ({
            index: chunk.index,
            content: chunk.content,
            contentHash: sha256(chunk.content),
          })),
          embeddings,
          ...snapshotFor(document),
          processedAt,
        });

        logger?.info('knowledge.ingestion.completed', {
          restaurantId: id,
          documentId: parsedDocumentId,
          version: activated.version,
          chunkCount: activated.chunkCount,
        });

        return {
          outcome: 'INGESTED',
          documentId: parsedDocumentId,
          version: activated.version,
          chunkCount: activated.chunkCount,
          embeddingModel: embeddingService.model,
          embeddingDimensions: embeddingService.dimensions,
          lastProcessedAt: processedAt,
        };
      } catch (error) {
        const failureCode =
          error instanceof IngestionError
            ? error.code
            : error instanceof DomainError
              ? error.code
              : 'INGESTION_FAILED';

        await markFailedQuietly(current, failureCode, id, parsedDocumentId);

        logger?.warn('knowledge.ingestion.failed', {
          restaurantId: id,
          documentId: parsedDocumentId,
          code: failureCode,
        });

        if (error instanceof IngestionError || error instanceof DomainError) {
          throw error;
        }

        throw new IngestionError('INGESTION_FAILED');
      }
    },

    async getStatus(restaurantId, documentId) {
      const id = parseRestaurantId(restaurantId);
      const parsedDocumentId = parseDocumentId(documentId);
      await requireDocument(id, parsedDocumentId);

      const ingestion = await ingestionRepository.findIngestion(
        id,
        parsedDocumentId,
      );
      if (ingestion === null) {
        return {
          documentId: parsedDocumentId,
          status: 'PENDING',
          version: 0,
          chunkCount: 0,
          embeddingModel: null,
          embeddingDimensions: null,
          pipelineConfigHash: null,
          attemptCount: 0,
          lastProcessedAt: null,
          lastErrorCode: null,
          lastErrorAt: null,
        };
      }

      return {
        documentId: ingestion.documentId,
        status: ingestion.status,
        version: ingestion.version,
        chunkCount: ingestion.chunkCount,
        embeddingModel: ingestion.embeddingModel,
        embeddingDimensions: ingestion.embeddingDimensions,
        pipelineConfigHash: ingestion.pipelineConfigHash,
        attemptCount: ingestion.attemptCount,
        lastProcessedAt: ingestion.lastProcessedAt,
        lastErrorCode: ingestion.lastErrorCode,
        lastErrorAt: ingestion.lastErrorAt,
      };
    },

    async listChunks(restaurantId, documentId, version) {
      const id = parseRestaurantId(restaurantId);
      const parsedDocumentId = parseDocumentId(documentId);
      await requireDocument(id, parsedDocumentId);

      return ingestionRepository.listChunks(id, parsedDocumentId, version);
    },
  };
}
