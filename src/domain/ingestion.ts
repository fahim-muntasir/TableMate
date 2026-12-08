import { z } from 'zod';

/**
 * Fixed vector dimension for the MVP. It is duplicated in the SQL column type
 * `vector(1536)` on purpose: PostgreSQL must reject vectors of any other size,
 * and changing this value requires a migration plus a full re-embedding.
 */
export const KNOWLEDGE_EMBEDDING_DIMENSIONS = 1536;

export const EMBEDDING_TASK_TYPE = 'RETRIEVAL_DOCUMENT' as const;

export const KNOWLEDGE_INGESTION_STATUSES = [
  'PENDING',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
] as const;

export type KnowledgeIngestionStatus =
  (typeof KNOWLEDGE_INGESTION_STATUSES)[number];

/** Defaults are character-based proxies for tokens; no tokenizer dependency. */
export const DEFAULT_CHUNKING_OPTIONS = {
  maxCharacters: 1_200,
  overlapCharacters: 200,
  normalizationVersion: 1,
} as const;

export const chunkingOptionsSchema = z
  .strictObject({
    maxCharacters: z.int().min(200).max(8_000),
    overlapCharacters: z.int().min(0).max(4_000),
    normalizationVersion: z.int().min(1),
  })
  .refine((value) => value.overlapCharacters < value.maxCharacters, {
    error: 'overlapCharacters must be smaller than maxCharacters',
    path: ['overlapCharacters'],
  });

export type ChunkingOptions = z.infer<typeof chunkingOptionsSchema>;

export interface KnowledgeIngestionResult {
  readonly outcome: 'INGESTED' | 'SKIPPED';
  readonly documentId: string;
  readonly version: number;
  readonly chunkCount: number;
  readonly embeddingModel: string;
  readonly embeddingDimensions: number;
  readonly lastProcessedAt: Date | null;
}

export interface KnowledgeIngestionStatusSummary {
  readonly documentId: string;
  readonly status: KnowledgeIngestionStatus;
  readonly version: number;
  readonly chunkCount: number;
  readonly embeddingModel: string | null;
  readonly embeddingDimensions: number | null;
  readonly pipelineConfigHash: string | null;
  readonly attemptCount: number;
  readonly lastProcessedAt: Date | null;
  readonly lastErrorCode: string | null;
  readonly lastErrorAt: Date | null;
}

export const INGESTION_ERROR_CODES = [
  'INGESTION_INVALID_INPUT',
  'INGESTION_DOCUMENT_NOT_PUBLISHED',
  'INGESTION_EMPTY_CONTENT',
  'INGESTION_ALREADY_RUNNING',
  'INGESTION_EMBEDDING_FAILED',
  'INGESTION_EMBEDDING_INVALID',
  'INGESTION_CONCURRENT_MODIFICATION',
  'INGESTION_VERSION_CONFLICT',
  'INGESTION_FAILED',
] as const;

export type IngestionErrorCode = (typeof INGESTION_ERROR_CODES)[number];

/**
 * Safe ingestion failure. It carries a stable code and a fixed message, never
 * provider text, SQL, stack traces, or credentials, so it can be logged and
 * returned to operators.
 */
export class IngestionError extends Error {
  readonly code: IngestionErrorCode;
  readonly retryable: boolean;

  constructor(code: IngestionErrorCode) {
    super(INGESTION_ERROR_MESSAGES[code]);
    this.name = 'IngestionError';
    this.code = code;
    this.retryable = INGESTION_RETRYABLE_CODES.has(code);
  }
}

const INGESTION_ERROR_MESSAGES: Record<IngestionErrorCode, string> = {
  INGESTION_INVALID_INPUT: 'The ingestion input is invalid.',
  INGESTION_DOCUMENT_NOT_PUBLISHED:
    'Only published knowledge documents can be ingested.',
  INGESTION_EMPTY_CONTENT:
    'The knowledge document has no content after normalization.',
  INGESTION_ALREADY_RUNNING:
    'This knowledge document is already being ingested.',
  INGESTION_EMBEDDING_FAILED: 'The embedding provider call failed.',
  INGESTION_EMBEDDING_INVALID:
    'The embedding provider returned an invalid vector.',
  INGESTION_CONCURRENT_MODIFICATION:
    'The knowledge document changed during ingestion.',
  INGESTION_VERSION_CONFLICT:
    'A newer ingestion version was activated while this ingestion was running.',
  INGESTION_FAILED: 'The knowledge ingestion failed.',
};

const INGESTION_RETRYABLE_CODES: ReadonlySet<IngestionErrorCode> = new Set([
  'INGESTION_ALREADY_RUNNING',
  'INGESTION_EMBEDDING_FAILED',
  'INGESTION_CONCURRENT_MODIFICATION',
  'INGESTION_VERSION_CONFLICT',
]);
