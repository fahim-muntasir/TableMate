import { embedMany, type EmbeddingModel } from 'ai';
import {
  EMBEDDING_TASK_TYPE,
  IngestionError,
  KNOWLEDGE_EMBEDDING_DIMENSIONS,
} from '../domain/ingestion.js';
import {
  validateAndNormalizeEmbeddings,
  type EmbeddingService,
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

/**
 * Gemini implementation of the embedding contract. It is the only module that
 * imports the AI SDK for embeddings, and it never logs inputs, vectors, or
 * provider error text.
 */
export function createGeminiEmbeddingService({
  model,
  modelId,
  dimensions = KNOWLEDGE_EMBEDDING_DIMENSIONS,
  maxRetries = 2,
  timeoutMs = 60_000,
}: GeminiEmbeddingServiceOptions): EmbeddingService {
  return {
    model: modelId,
    dimensions,

    async embedTexts(texts) {
      if (texts.length === 0) {
        return [];
      }

      let embeddings: readonly (readonly number[])[];

      try {
        const result = await embedMany({
          model,
          values: [...texts],
          dimensions,
          maxRetries,
          // Sequential batches avoid sudden rate-limit spikes during ingestion.
          maxParallelCalls: 1,
          abortSignal: AbortSignal.timeout(timeoutMs),
          providerOptions: {
            google: { taskType: EMBEDDING_TASK_TYPE },
          },
        });
        embeddings = result.embeddings;
      } catch {
        // Provider messages can include request details; never surface them.
        throw new IngestionError('INGESTION_EMBEDDING_FAILED');
      }

      return validateAndNormalizeEmbeddings(
        embeddings,
        texts.length,
        dimensions,
      );
    },
  };
}
