import { DatabaseError } from '../db/errors.js';
import { DomainError } from '../domain/errors.js';
import {
  IngestionError,
  KNOWLEDGE_EMBEDDING_DIMENSIONS,
} from '../domain/ingestion.js';
import {
  knowledgeMetadataSchema,
  restaurantIdSchema,
  type KnowledgeMetadata,
} from '../domain/knowledge.js';
import {
  DEFAULT_MIN_SIMILARITY,
  DEFAULT_RETRIEVAL_TOP_K,
  RetrievalError,
  retrievalOptionsSchema,
  retrievalQuerySchema,
  type RetrievedKnowledgeChunk,
  type RetrievalMetadataFilters,
  type RetrievalOptions,
} from '../domain/retrieval.js';
import type { Logger } from '../logging/logger.js';
import type { KnowledgeRetrievalRepository } from '../repositories/knowledge-retrieval.repository.js';
import type { KnowledgeRepository } from '../repositories/knowledge.repository.js';
import type { RestaurantRepository } from '../repositories/restaurant.repository.js';
import {
  validateAndNormalizeEmbeddings,
  type QueryEmbeddingService,
} from './embedding.service.js';
import { parseInput } from './knowledge-validation.js';

export interface KnowledgeRetrievalService {
  /**
   * Returns active, published chunks ranked by cosine similarity. `restaurantId`
   * is trusted application context and never comes from a model or customer.
   */
  search(
    restaurantId: string,
    query: string,
    options?: RetrievalOptions,
  ): Promise<readonly RetrievedKnowledgeChunk[]>;
}

export interface KnowledgeRetrievalServiceOptions {
  readonly restaurantRepository: RestaurantRepository;
  readonly knowledgeRepository: KnowledgeRepository;
  readonly retrievalRepository: KnowledgeRetrievalRepository;
  readonly queryEmbeddingService: QueryEmbeddingService;
  readonly logger?: Logger;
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

function definedMetadataFilters(
  filters: RetrievalMetadataFilters | undefined,
): Record<string, string> | undefined {
  if (filters === undefined) {
    return undefined;
  }

  const entries = Object.entries(filters).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  );

  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

function mapEmbeddingFailure(error: unknown): never {
  if (error instanceof IngestionError) {
    throw new RetrievalError(
      error.code === 'INGESTION_EMBEDDING_INVALID'
        ? 'RETRIEVAL_EMBEDDING_INVALID'
        : 'RETRIEVAL_EMBEDDING_FAILED',
    );
  }

  // Database errors and other typed failures keep their identity.
  throw error;
}

export function createKnowledgeRetrievalService({
  restaurantRepository,
  knowledgeRepository,
  retrievalRepository,
  queryEmbeddingService,
  logger,
}: KnowledgeRetrievalServiceOptions): KnowledgeRetrievalService {
  return {
    async search(restaurantId, query, options) {
      const id = parseInput(
        restaurantIdSchema,
        restaurantId,
        'Invalid restaurant id',
      );
      const parsedQuery = parseInput(
        retrievalQuerySchema,
        query,
        'Invalid retrieval query',
      );
      const parsedOptions = parseInput(
        retrievalOptionsSchema,
        options ?? {},
        'Invalid retrieval options',
      );

      const restaurant = await restaurantRepository.findById(id);
      if (restaurant === null) {
        throw new DomainError('RESTAURANT_NOT_FOUND');
      }

      let resolvedCategoryId = parsedOptions.categoryId;
      if (parsedOptions.categoryKey !== undefined) {
        const category = await knowledgeRepository.findCategoryByKey(
          id,
          parsedOptions.categoryKey,
        );
        if (category === null) {
          throw new DomainError('KNOWLEDGE_CATEGORY_NOT_FOUND');
        }
        resolvedCategoryId = category.id;
      } else if (resolvedCategoryId !== undefined) {
        const category = await knowledgeRepository.findCategory(
          id,
          resolvedCategoryId,
        );
        if (category === null) {
          throw new DomainError('KNOWLEDGE_CATEGORY_NOT_FOUND');
        }
      }

      const configs = await retrievalRepository.findActiveEmbeddingConfigs(id);
      if (configs.length === 0) {
        // Nothing active to compare against; skip the provider call entirely.
        logger?.debug('knowledge.retrieval.empty', { restaurantId: id });
        return [];
      }

      // Refuse to compare vectors from a different model or dimension instead
      // of silently filtering every row. A partially re-embedded restaurant
      // stays blocked until ingestion makes its configuration uniform again.
      const compatible = configs.every(
        (config) =>
          config.embeddingModel === queryEmbeddingService.model &&
          config.embeddingDimensions === queryEmbeddingService.dimensions,
      );
      if (!compatible) {
        logger?.warn('knowledge.retrieval.embedding_mismatch', {
          restaurantId: id,
        });
        throw new RetrievalError('RETRIEVAL_EMBEDDING_MISMATCH');
      }

      if (queryEmbeddingService.dimensions !== KNOWLEDGE_EMBEDDING_DIMENSIONS) {
        throw new RetrievalError('RETRIEVAL_EMBEDDING_MISMATCH');
      }

      let queryVector: readonly number[];
      try {
        queryVector = await queryEmbeddingService.embedQuery(parsedQuery);
      } catch (error) {
        mapEmbeddingFailure(error);
      }

      // Revalidate even though the adapter does: any QueryEmbeddingService
      // implementation must fail closed before a vector reaches SQL.
      let normalized: readonly number[];
      try {
        const [validated] = validateAndNormalizeEmbeddings(
          [queryVector],
          1,
          KNOWLEDGE_EMBEDDING_DIMENSIONS,
        );
        if (validated === undefined) {
          throw new IngestionError('INGESTION_EMBEDDING_INVALID');
        }
        normalized = validated;
      } catch (error) {
        mapEmbeddingFailure(error);
      }

      const minSimilarity =
        parsedOptions.minSimilarity ?? DEFAULT_MIN_SIMILARITY;
      const topK = parsedOptions.topK ?? DEFAULT_RETRIEVAL_TOP_K;
      const metadataFilters = definedMetadataFilters(
        parsedOptions.metadataFilters,
      );

      const matches = await retrievalRepository.searchChunks({
        restaurantId: id,
        queryEmbedding: normalized,
        embeddingModel: queryEmbeddingService.model,
        embeddingDimensions: queryEmbeddingService.dimensions,
        topK,
        // Similarity = 1 - cosine distance, so "at least minSimilarity"
        // becomes "at most 1 - minSimilarity" distance in SQL.
        maxDistance: 1 - minSimilarity,
        ...(resolvedCategoryId !== undefined
          ? { categoryId: resolvedCategoryId }
          : {}),
        ...(metadataFilters !== undefined ? { metadataFilters } : {}),
      });

      return matches.map((match) => {
        if (!Number.isFinite(match.distance)) {
          throw new DatabaseError();
        }

        const similarity = 1 - match.distance;
        if (!Number.isFinite(similarity)) {
          throw new DatabaseError();
        }

        return {
          chunkId: match.chunkId,
          content: match.content,
          similarity,
          restaurantId: match.restaurantId,
          documentId: match.documentId,
          documentKey: match.documentKey,
          documentTitle: match.documentTitle,
          categoryId: match.categoryId,
          categoryKey: match.categoryKey,
          categoryName: match.categoryName,
          source: match.source,
          chunkIndex: match.chunkIndex,
          version: match.version,
          metadata: validatedMetadata(match.metadata),
        };
      });
    },
  };
}
