import { embedMany, type EmbeddingModel } from 'ai';
import {
  EMBEDDING_TASK_TYPE,
  IngestionError,
  KNOWLEDGE_EMBEDDING_DIMENSIONS,
} from '../domain/ingestion.js';
import { QUERY_EMBEDDING_TASK_TYPE } from '../domain/retrieval.js';
import {
  validateAndNormalizeEmbeddings,
  type EmbeddingService,
  type QueryEmbeddingService,
} from '../services/embedding.service.js';

export interface GeminiEmbeddingServiceOptions {
  /** Provider model instance, built by composition from `google.embedding(id)`. */
  readonly model: EmbeddingModel;
  /** Provider model ID stored with the ingestion record. */
  readonly modelId: string;
  readonly dimensions?: number;
  readonly maxRetries?: number;
  readonly timeoutMs?: number;
}

export type GeminiEmbeddingService = EmbeddingService & QueryEmbeddingService;

/**
 * Gemini implementation of the embedding contracts. It is the only module that
 * imports the AI SDK for embeddings, and it never logs inputs, vectors, or
 * provider error text.
 *
 * Documents use `RETRIEVAL_DOCUMENT` and queries use `RETRIEVAL_QUERY`; the
 * Gemini documentation pairs those task types for retrieval. Only the model
 * and dimensions are persisted per ingestion record, so retrieval checks those
 * at runtime before comparing vectors.
 */
export function createGeminiEmbeddingService({
  model,
  modelId,
  dimensions = KNOWLEDGE_EMBEDDING_DIMENSIONS,
  maxRetries = 2,
  timeoutMs = 60_000,
}: GeminiEmbeddingServiceOptions): GeminiEmbeddingService {
  async function embedValues(
    values: readonly string[],
    taskType: typeof EMBEDDING_TASK_TYPE | typeof QUERY_EMBEDDING_TASK_TYPE,
  ): Promise<readonly (readonly number[])[]> {
    if (values.length === 0) {
      return [];
    }

    let embeddings: readonly (readonly number[])[];

    try {
      const result = await embedMany({
        model,
        values: [...values],
        dimensions,
        maxRetries,
        // Sequential batches avoid sudden rate-limit spikes during ingestion.
        maxParallelCalls: 1,
        abortSignal: AbortSignal.timeout(timeoutMs),
        providerOptions: {
          google: { taskType },
        },
      });
      embeddings = result.embeddings;
    } catch {
      // Provider messages can include request details; never surface them.
      throw new IngestionError('INGESTION_EMBEDDING_FAILED');
    }

    return validateAndNormalizeEmbeddings(embeddings, values.length, dimensions);
  }

  return {
    model: modelId,
    dimensions,

    async embedTexts(texts) {
      return embedValues(texts, EMBEDDING_TASK_TYPE);
    },

    async embedQuery(text) {
      const [vector] = await embedValues([text], QUERY_EMBEDDING_TASK_TYPE);
      if (vector === undefined) {
        throw new IngestionError('INGESTION_EMBEDDING_INVALID');
      }

      return vector;
    },
  };
}
