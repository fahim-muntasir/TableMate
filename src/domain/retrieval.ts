import { z } from 'zod';
import type { KnowledgeMetadata } from './knowledge.js';
import {
  knowledgeKeySchema,
  knowledgeRecordIdSchema,
} from './knowledge.js';

/**
 * Semantic retrieval contracts. Retrieval is a management-plane capability in
 * this milestone: it is reusable by the application, but no agent tool,
 * system instruction, Telegram handler, or terminal command calls it yet.
 */

/** Verified against the installed Google provider types and the Gemini docs. */
export const QUERY_EMBEDDING_TASK_TYPE = 'RETRIEVAL_QUERY' as const;

export const DEFAULT_RETRIEVAL_TOP_K = 5;

/**
 * Retrieval feeds a model context window, so the result set stays small and
 * bounded even when a caller asks for more.
 */
export const MAX_RETRIEVAL_TOP_K = 20;

/**
 * Cosine similarity in [-1, 1]. The default keeps clearly unrelated chunks out
 * while still returning moderately related policies for a small corpus.
 */
export const DEFAULT_MIN_SIMILARITY = 0.35;

/** Comfortably below the 2,048-token input limit of the embedding model. */
export const MAX_RETRIEVAL_QUERY_LENGTH = 1_000;

/**
 * Metadata filtering is exact-match and restricted to known keys. The values
 * come from the flat metadata convention used by the knowledge seed. Arbitrary
 * keys or expressions are rejected so the filter can never become a query
 * language.
 */
export const RETRIEVAL_METADATA_FILTER_KEYS = [
  'source',
  'language',
  'reviewed',
  'validFrom',
  'validUntil',
] as const;

export type RetrievalMetadataFilterKey =
  (typeof RETRIEVAL_METADATA_FILTER_KEYS)[number];

const metadataFilterValueSchema = z.string().trim().min(1).max(200);

export const retrievalMetadataFiltersSchema = z
  .strictObject({
    source: metadataFilterValueSchema.optional(),
    language: metadataFilterValueSchema.optional(),
    reviewed: metadataFilterValueSchema.optional(),
    validFrom: metadataFilterValueSchema.optional(),
    validUntil: metadataFilterValueSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    error: 'at least one metadata filter is required',
  });

export type RetrievalMetadataFilters = z.infer<
  typeof retrievalMetadataFiltersSchema
>;

export const retrievalQuerySchema = z
  .string()
  .trim()
  .min(1, { error: 'must not be empty' })
  .max(MAX_RETRIEVAL_QUERY_LENGTH, {
    error: `must be at most ${MAX_RETRIEVAL_QUERY_LENGTH} characters`,
  });

export const retrievalOptionsSchema = z
  .strictObject({
    topK: z.int().min(1).max(MAX_RETRIEVAL_TOP_K).optional(),
    /**
     * Cosine similarity threshold. It is compared against
     * `1 - (embedding <=> query)`, not against raw cosine distance.
     */
    minSimilarity: z.number().finite().min(-1).max(1).optional(),
    /** Opaque internal category record ID, scoped to the restaurant. */
    categoryId: knowledgeRecordIdSchema.optional(),
    /** Stable, human-readable category key resolved to an ID by the service. */
    categoryKey: knowledgeKeySchema.optional(),
    metadataFilters: retrievalMetadataFiltersSchema.optional(),
  })
  .refine(
    (value) =>
      value.categoryId === undefined || value.categoryKey === undefined,
    { error: 'categoryId and categoryKey cannot be used together' },
  );

export type RetrievalOptions = z.infer<typeof retrievalOptionsSchema>;

export interface RetrievedKnowledgeChunk {
  readonly chunkId: string;
  readonly content: string;
  /** Cosine similarity: 1.0 is identical direction, 0.0 is unrelated. */
  readonly similarity: number;
  readonly restaurantId: string;
  readonly documentId: string;
  readonly documentKey: string;
  readonly documentTitle: string;
  readonly categoryId: string;
  readonly categoryKey: string;
  readonly categoryName: string;
  readonly source: string | null;
  readonly chunkIndex: number;
  readonly version: number;
  readonly metadata: KnowledgeMetadata | null;
}

export const RETRIEVAL_ERROR_CODES = [
  'RETRIEVAL_EMBEDDING_FAILED',
  'RETRIEVAL_EMBEDDING_INVALID',
  'RETRIEVAL_EMBEDDING_MISMATCH',
] as const;

export type RetrievalErrorCode = (typeof RETRIEVAL_ERROR_CODES)[number];

/**
 * Safe retrieval failure. It never carries provider text, vectors, query text,
 * SQL, or credentials, so it can be logged or surfaced to an operator.
 */
export class RetrievalError extends Error {
  readonly code: RetrievalErrorCode;
  readonly retryable: boolean;

  constructor(code: RetrievalErrorCode) {
    super(RETRIEVAL_ERROR_MESSAGES[code]);
    this.name = 'RetrievalError';
    this.code = code;
    this.retryable = code === 'RETRIEVAL_EMBEDDING_FAILED';
  }
}

const RETRIEVAL_ERROR_MESSAGES: Record<RetrievalErrorCode, string> = {
  RETRIEVAL_EMBEDDING_FAILED: 'The query embedding provider call failed.',
  RETRIEVAL_EMBEDDING_INVALID: 'The query embedding vector is invalid.',
  RETRIEVAL_EMBEDDING_MISMATCH:
    'The configured embedding model does not match the active document embeddings.',
};
