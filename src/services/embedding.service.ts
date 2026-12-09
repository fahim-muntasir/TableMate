import {
  IngestionError,
  KNOWLEDGE_EMBEDDING_DIMENSIONS,
} from '../domain/ingestion.js';

/**
 * Provider-independent embedding contract. Implementations live outside
 * `src/services/` so this module stays free of provider SDK imports.
 */
export interface EmbeddingService {
  readonly model: string;
  readonly dimensions: number;
  embedTexts(texts: readonly string[]): Promise<readonly (readonly number[])[]>;
}

/**
 * Narrow contract for query embedding. It is separate from the document
 * contract so ingestion fakes and callers are unaffected and the retrieval
 * service cannot accidentally embed documents.
 */
export interface QueryEmbeddingService {
  readonly model: string;
  readonly dimensions: number;
  embedQuery(text: string): Promise<readonly number[]>;
}

/**
 * Validates provider output and L2-normalizes every vector. Normalization is
 * required for `gemini-embedding-001` output below 3072 dimensions and keeps
 * cosine indexing consistent for every provider.
 */
export function validateAndNormalizeEmbeddings(
  values: readonly (readonly number[])[],
  expectedCount: number,
  expectedDimensions: number = KNOWLEDGE_EMBEDDING_DIMENSIONS,
): readonly (readonly number[])[] {
  if (values.length !== expectedCount) {
    throw new IngestionError('INGESTION_EMBEDDING_INVALID');
  }

  return values.map((vector) => {
    if (!Array.isArray(vector) || vector.length !== expectedDimensions) {
      throw new IngestionError('INGESTION_EMBEDDING_INVALID');
    }

    let sumOfSquares = 0;
    for (const value of vector) {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new IngestionError('INGESTION_EMBEDDING_INVALID');
      }
      sumOfSquares += value * value;
    }

    const norm = Math.sqrt(sumOfSquares);
    if (!Number.isFinite(norm) || norm <= 0) {
      throw new IngestionError('INGESTION_EMBEDDING_INVALID');
    }

    return vector.map((value) => value / norm);
  });
}
