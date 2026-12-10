import type {
  EvaluationChunk,
  EvaluationFailure,
  EvaluationQuestion,
  RetrievalQuestionResult,
  RetrievalSummary,
} from './domain.js';
import {
  evaluateRetrievalQuestion,
  safeError,
  summarizeRetrieval,
} from './metrics.js';

export interface RetrievalSearchOptions {
  readonly topK: number;
  readonly minSimilarity: number;
}

export type EvaluationSearch = (
  restaurantId: string,
  query: string,
  options: RetrievalSearchOptions,
) => Promise<readonly EvaluationChunk[]>;

export interface RetrievalEvaluationOptions {
  readonly questions: readonly EvaluationQuestion[];
  readonly search: EvaluationSearch;
  readonly topK: number;
  readonly minSimilarity: number;
  readonly now?: (() => number) | undefined;
  readonly onProgress?:
    | ((completed: number, total: number) => void)
    | undefined;
}

export interface RetrievalEvaluationResult {
  readonly results: readonly RetrievalQuestionResult[];
  readonly summary: RetrievalSummary;
  readonly failures: readonly EvaluationFailure[];
  readonly chunksByQuestionId: ReadonlyMap<string, readonly EvaluationChunk[]>;
}

/**
 * Runs retrieval for each question and applies deterministic scoring. A single
 * provider or database failure becomes one failed case instead of aborting the
 * whole run, so reports still reveal partial quality and error patterns.
 */
export async function evaluateRetrieval({
  questions,
  search,
  topK,
  minSimilarity,
  now = Date.now,
  onProgress,
}: RetrievalEvaluationOptions): Promise<RetrievalEvaluationResult> {
  const results: RetrievalQuestionResult[] = [];
  const failures: EvaluationFailure[] = [];
  const chunksByQuestionId = new Map<string, readonly EvaluationChunk[]>();

  let completed = 0;
  for (const question of questions) {
    const startedAt = now();
    let chunks: readonly EvaluationChunk[] = [];
    let error: unknown;

    try {
      chunks = await search(question.restaurantId, question.question, {
        topK,
        minSimilarity,
      });
    } catch (caught) {
      error = caught;
    }

    chunksByQuestionId.set(question.id, chunks);
    const result = evaluateRetrievalQuestion({
      question,
      chunks,
      latencyMs: Math.max(0, now() - startedAt),
      ...(error !== undefined ? { error } : {}),
    });
    results.push(result);

    if (result.error !== undefined) {
      failures.push({
        questionId: question.id,
        restaurantId: question.restaurantId,
        scenario: question.scenario,
        phase: 'retrieval',
        error: result.error,
      });
    }

    completed += 1;
    onProgress?.(completed, questions.length);
  }

  return {
    results,
    summary: summarizeRetrieval(results),
    failures,
    chunksByQuestionId,
  };
}

export function failureFromResult(
  result: RetrievalQuestionResult,
): EvaluationFailure | null {
  if (result.error === undefined) {
    return null;
  }

  return {
    questionId: result.questionId,
    restaurantId: result.restaurantId,
    scenario: result.scenario,
    phase: 'retrieval',
    error: result.error,
  };
}

export function failureFromError(
  question: EvaluationQuestion,
  phase: 'answer' | 'judge',
  error: unknown,
): EvaluationFailure {
  return {
    questionId: question.id,
    restaurantId: question.restaurantId,
    scenario: question.scenario,
    phase,
    error: safeError(error),
  };
}
