import { describe, expect, it } from 'vitest';
import { MockEmbeddingModelV4 } from 'ai/test';
import {
  IngestionError,
  type IngestionErrorCode,
} from '../../../src/domain/ingestion.js';
import { createGeminiEmbeddingService } from '../../../src/embeddings/gemini-embedding.js';
import { validateAndNormalizeEmbeddings } from '../../../src/services/embedding.service.js';

function expectIngestionError(
  run: () => unknown,
  code: IngestionErrorCode,
): void {
  try {
    run();
    throw new Error('Expected an IngestionError');
  } catch (error) {
    expect(error).toBeInstanceOf(IngestionError);
    expect((error as IngestionError).code).toBe(code);
  }
}

function makeModel(
  doEmbed: MockEmbeddingModelV4['doEmbed'],
  maxEmbeddingsPerCall = 100,
): MockEmbeddingModelV4 {
  return new MockEmbeddingModelV4({
    provider: 'google',
    modelId: 'gemini-embedding-001',
    maxEmbeddingsPerCall,
    supportsParallelCalls: true,
    doEmbed,
  });
}

function unitVectors(values: readonly string[], dimensions: number) {
  const vectors = values.map((_, index) => {
    const vector = Array.from({ length: dimensions }, () => 0);
    vector[index % dimensions] = 1;
    return vector;
  });

  return { embeddings: vectors, warnings: [] };
}

describe('validateAndNormalizeEmbeddings', () => {
  it('L2-normalizes finite vectors', () => {
    expect(validateAndNormalizeEmbeddings([[3, 4]], 1, 2)).toEqual([[0.6, 0.8]]);
  });

  it('rejects a count that does not match the input', () => {
    expectIngestionError(
      () => validateAndNormalizeEmbeddings([[1, 0]], 2, 2),
      'INGESTION_EMBEDDING_INVALID',
    );
  });

  it('rejects the wrong number of dimensions', () => {
    expectIngestionError(
      () => validateAndNormalizeEmbeddings([[1, 0, 0]], 1, 2),
      'INGESTION_EMBEDDING_INVALID',
    );
  });

  it('rejects non-finite values', () => {
    expectIngestionError(
      () => validateAndNormalizeEmbeddings([[1, Number.NaN]], 1, 2),
      'INGESTION_EMBEDDING_INVALID',
    );
    expectIngestionError(
      () => validateAndNormalizeEmbeddings([[1, Number.POSITIVE_INFINITY]], 1, 2),
      'INGESTION_EMBEDDING_INVALID',
    );
  });

  it('rejects a zero vector', () => {
    expectIngestionError(
      () => validateAndNormalizeEmbeddings([[0, 0]], 1, 2),
      'INGESTION_EMBEDDING_INVALID',
    );
  });
});

describe('createGeminiEmbeddingService', () => {
  it('embeds texts in order and forwards dimensions and task type', async () => {
    const model = makeModel(async ({ values, dimensions }) => ({
      embeddings: values.map((_, index) =>
        index === 0 ? [3, 4] : [0, 2],
      ),
      warnings: [],
    }));
    const service = createGeminiEmbeddingService({
      model,
      modelId: 'gemini-embedding-001',
      dimensions: 2,
      maxRetries: 0,
    });

    const result = await service.embedTexts(['first', 'second']);

    expect(result).toEqual([
      [0.6, 0.8],
      [0, 1],
    ]);
    expect(model.doEmbedCalls).toHaveLength(1);
    expect(model.doEmbedCalls[0]?.values).toEqual(['first', 'second']);
    expect(model.doEmbedCalls[0]?.dimensions).toBe(2);
    expect(model.doEmbedCalls[0]?.providerOptions).toEqual({
      google: { taskType: 'RETRIEVAL_DOCUMENT' },
    });
  });

  it('splits values into provider-sized batches sequentially', async () => {
    const model = makeModel(
      async ({ values }) => unitVectors(values, 2),
      2,
    );
    const service = createGeminiEmbeddingService({
      model,
      modelId: 'gemini-embedding-001',
      dimensions: 2,
      maxRetries: 0,
    });

    const result = await service.embedTexts(['a', 'b', 'c', 'd', 'e']);

    expect(result).toHaveLength(5);
    expect(model.doEmbedCalls.map((call) => call.values.length)).toEqual([
      2, 2, 1,
    ]);
  });

  it('returns no vectors and makes no provider call for empty input', async () => {
    const model = makeModel(async ({ values }) => unitVectors(values, 2));
    const service = createGeminiEmbeddingService({
      model,
      modelId: 'gemini-embedding-001',
      dimensions: 2,
    });

    await expect(service.embedTexts([])).resolves.toEqual([]);
    expect(model.doEmbedCalls).toHaveLength(0);
  });

  it('maps provider failures to a safe error without leaking text', async () => {
    const model = makeModel(async () => {
      throw new Error('provider secret api key abc123');
    });
    const service = createGeminiEmbeddingService({
      model,
      modelId: 'gemini-embedding-001',
      dimensions: 2,
      maxRetries: 0,
    });

    try {
      await service.embedTexts(['text']);
      throw new Error('Expected the provider call to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(IngestionError);
      expect((error as IngestionError).code).toBe(
        'INGESTION_EMBEDDING_FAILED',
      );
      expect((error as Error).message).not.toContain('secret');
      expect((error as Error).message).not.toContain('abc123');
    }
  });

  it('rejects invalid provider vectors', async () => {
    const model = makeModel(async () => ({
      embeddings: [[1, 2, 3]],
      warnings: [],
    }));
    const service = createGeminiEmbeddingService({
      model,
      modelId: 'gemini-embedding-001',
      dimensions: 2,
      maxRetries: 0,
    });

    await expect(service.embedTexts(['text'])).rejects.toMatchObject({
      code: 'INGESTION_EMBEDDING_INVALID',
    });
  });

  it('embeds a query with RETRIEVAL_QUERY and normalizes the vector', async () => {
    const model = makeModel(async ({ values }) => ({
      embeddings: values.map(() => [3, 4]),
      warnings: [],
    }));
    const service = createGeminiEmbeddingService({
      model,
      modelId: 'gemini-embedding-001',
      dimensions: 2,
      maxRetries: 0,
    });

    await expect(service.embedQuery('late check-in')).resolves.toEqual([
      0.6, 0.8,
    ]);
    expect(model.doEmbedCalls).toHaveLength(1);
    expect(model.doEmbedCalls[0]?.values).toEqual(['late check-in']);
    expect(model.doEmbedCalls[0]?.dimensions).toBe(2);
    expect(model.doEmbedCalls[0]?.providerOptions).toEqual({
      google: { taskType: 'RETRIEVAL_QUERY' },
    });
  });

  it('maps a query provider failure without leaking provider text', async () => {
    const model = makeModel(async () => {
      throw new Error('provider secret api key abc123');
    });
    const service = createGeminiEmbeddingService({
      model,
      modelId: 'gemini-embedding-001',
      dimensions: 2,
      maxRetries: 0,
    });

    try {
      await service.embedQuery('late check-in');
      throw new Error('Expected the provider call to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(IngestionError);
      expect((error as IngestionError).code).toBe(
        'INGESTION_EMBEDDING_FAILED',
      );
      expect((error as Error).message).not.toContain('secret');
      expect((error as Error).message).not.toContain('abc123');
    }
  });

  it('rejects an invalid query vector from the provider', async () => {
    const model = makeModel(async () => ({
      embeddings: [[1, 2, 3]],
      warnings: [],
    }));
    const service = createGeminiEmbeddingService({
      model,
      modelId: 'gemini-embedding-001',
      dimensions: 2,
      maxRetries: 0,
    });

    await expect(service.embedQuery('late check-in')).rejects.toMatchObject({
      code: 'INGESTION_EMBEDDING_INVALID',
    });
  });
});
