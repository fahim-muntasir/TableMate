import type {
  EvaluationChunk,
  EvaluationQuestion,
  MetricBucket,
  RetrievalQuestionResult,
  RetrievalSummary,
  SafeEvaluationError,
} from './domain.js';
import { mean, percentile, roundMetric, uniqueStrings } from './text.js';

export function chunkIsRelevant(
  chunk: EvaluationChunk,
  question: EvaluationQuestion,
): boolean {
  if (!question.expectedDocumentKeys.includes(chunk.documentKey)) {
    return false;
  }

  if (question.expectedChunkIndexes === undefined) {
    return true;
  }

  return question.expectedChunkIndexes.includes(chunk.chunkIndex);
}

function errorCode(error: unknown): SafeEvaluationError {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code.length > 0) {
      return {
        code,
        retryable:
          'retryable' in error &&
          (error as { retryable?: unknown }).retryable === true,
      };
    }
  }

  return { code: 'UNKNOWN_ERROR', retryable: false };
}

export function safeError(error: unknown): SafeEvaluationError {
  return errorCode(error);
}

function isValidChunk(chunk: EvaluationChunk): boolean {
  return (
    chunk.chunkId.trim().length > 0 &&
    chunk.documentKey.trim().length > 0 &&
    chunk.content.trim().length > 0 &&
    Number.isFinite(chunk.similarity) &&
    Number.isInteger(chunk.chunkIndex) &&
    chunk.chunkIndex >= 0
  );
}

export function evaluateRetrievalQuestion(input: {
  readonly question: EvaluationQuestion;
  readonly chunks: readonly EvaluationChunk[];
  readonly latencyMs: number;
  readonly error?: unknown;
}): RetrievalQuestionResult {
  const { question, chunks, latencyMs, error } = input;
  const expectedCount = question.expectedDocumentKeys.length;
  const validChunks = chunks.filter(isValidChunk);
  const invalidResultCount = chunks.length - validChunks.length;
  const retrievedCount = validChunks.length;
  const tenantViolations = chunks.filter(
    (chunk) => chunk.restaurantId !== question.restaurantId,
  ).length;

  if (error !== undefined) {
    return {
      questionId: question.id,
      restaurantId: question.restaurantId,
      scenario: question.scenario,
      topics: question.topics,
      expectedDocumentKeys: question.expectedDocumentKeys,
      retrievedDocuments: validChunks.map((chunk) => chunk.documentKey),
      retrievedChunkIndexes: validChunks.map((chunk) => chunk.chunkIndex),
      relevantReturned: 0,
      expectedCount,
      retrievedCount,
      invalidResultCount,
      precision: 0,
      recall: 0,
      reciprocalRank: 0,
      hit: false,
      tenantViolations,
      empty: retrievedCount === 0,
      falsePositive: false,
      latencyMs,
      error: safeError(error),
    };
  }

  const relevance = validChunks.map((chunk) =>
    chunkIsRelevant(chunk, question),
  );
  const relevantReturned = relevance.filter(Boolean).length;
  const firstRelevantIndex = relevance.findIndex(Boolean);
  const reciprocalRank =
    firstRelevantIndex < 0 ? 0 : 1 / (firstRelevantIndex + 1);
  const retrievedDocuments = uniqueStrings(
    validChunks
      .filter((_, index) => relevance[index] === true)
      .map((chunk) => chunk.documentKey),
  );
  const retrievedDocumentsInOrder = uniqueStrings(
    validChunks.map((chunk) => chunk.documentKey),
  );
  const expectedDocumentsRetrieved = retrievedDocuments.length;

  const precision =
    retrievedCount === 0
      ? expectedCount === 0
        ? 1
        : 0
      : relevantReturned / retrievedCount;
  const recall =
    expectedCount === 0
      ? retrievedCount === 0
        ? 1
        : 0
      : expectedDocumentsRetrieved / expectedCount;
  const hit =
    expectedCount === 0
      ? retrievedCount === 0
      : expectedDocumentsRetrieved > 0;

  return {
    questionId: question.id,
    restaurantId: question.restaurantId,
    scenario: question.scenario,
    topics: question.topics,
    expectedDocumentKeys: question.expectedDocumentKeys,
    retrievedDocuments: retrievedDocumentsInOrder,
    retrievedChunkIndexes: validChunks.map((chunk) => chunk.chunkIndex),
    relevantReturned,
    expectedCount,
    retrievedCount,
    invalidResultCount,
    precision: roundMetric(precision),
    recall: roundMetric(recall),
    reciprocalRank: roundMetric(reciprocalRank),
    hit,
    tenantViolations,
    empty: retrievedCount === 0,
    falsePositive: expectedCount === 0 && retrievedCount > 0,
    latencyMs,
    ...(invalidResultCount > 0
      ? { error: { code: 'INVALID_RESULT', retryable: false } }
      : {}),
  };
}

export function emptyMetricBucket(): MetricBucket {
  return {
    questionCount: 0,
    precision: 0,
    recall: 0,
    mrr: 0,
    hitRate: 0,
    tenantViolationCount: 0,
    errorCount: 0,
  };
}

export function metricBucket(
  results: readonly RetrievalQuestionResult[],
): MetricBucket {
  if (results.length === 0) {
    return emptyMetricBucket();
  }

  return {
    questionCount: results.length,
    precision: roundMetric(mean(results.map((result) => result.precision))),
    recall: roundMetric(mean(results.map((result) => result.recall))),
    mrr: roundMetric(mean(results.map((result) => result.reciprocalRank))),
    hitRate: roundMetric(
      mean(results.map((result) => (result.hit ? 1 : 0))),
    ),
    tenantViolationCount: results.reduce(
      (total, result) => total + result.tenantViolations,
      0,
    ),
    errorCount: results.filter((result) => result.error !== undefined).length,
  };
}

function groupedMetricBuckets(
  results: readonly RetrievalQuestionResult[],
  keyFor: (result: RetrievalQuestionResult) => readonly string[],
): Readonly<Record<string, MetricBucket>> {
  const groups = new Map<string, RetrievalQuestionResult[]>();

  for (const result of results) {
    for (const key of keyFor(result)) {
      const group = groups.get(key) ?? [];
      group.push(result);
      groups.set(key, group);
    }
  }

  return Object.fromEntries(
    [...groups.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, group]) => [key, metricBucket(group)]),
  );
}

export function summarizeRetrieval(
  results: readonly RetrievalQuestionResult[],
): RetrievalSummary {
  const answerable = results.filter((result) => result.expectedCount > 0);
  const unanswerable = results.filter((result) => result.expectedCount === 0);
  const latencies = results.map((result) => result.latencyMs);

  return {
    ...metricBucket(results),
    answerable: metricBucket(answerable),
    unanswerable: {
      questionCount: unanswerable.length,
      emptyRate: roundMetric(
        unanswerable.length === 0
          ? 0
          : mean(unanswerable.map((result) => (result.empty ? 1 : 0))),
      ),
      falsePositiveRate: roundMetric(
        unanswerable.length === 0
          ? 0
          : mean(unanswerable.map((result) => (result.falsePositive ? 1 : 0))),
      ),
    },
    latencyMs: {
      mean: roundMetric(mean(latencies)),
      p50: roundMetric(percentile(latencies, 0.5)),
      p95: roundMetric(percentile(latencies, 0.95)),
    },
    byRestaurant: groupedMetricBuckets(results, (result) => [
      result.restaurantId,
    ]),
    byScenario: groupedMetricBuckets(results, (result) => [result.scenario]),
    byTopic: groupedMetricBuckets(results, (result) => result.topics),
  };
}
