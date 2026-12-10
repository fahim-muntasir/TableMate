import { evaluateAnswer } from './checks.js';
import { summarizeAnswers } from './answer-metrics.js';
import type {
  AnswerQuestionResult,
  AnswerSummary,
  EvaluationChunk,
  EvaluationFailure,
  EvaluationQuestion,
  SafeEvaluationError,
} from './domain.js';
import { failureFromError } from './retrieval-evaluator.js';

export interface AgentQuestionRun {
  readonly answer: string;
  readonly retrievedChunks: readonly EvaluationChunk[];
  readonly retrievalCalled: boolean;
  readonly answerError?: SafeEvaluationError;
}

export type AgentQuestionRunner = (
  question: EvaluationQuestion,
) => Promise<AgentQuestionRun>;

export interface AgentEvaluationOptions {
  readonly questions: readonly EvaluationQuestion[];
  readonly runQuestion: AgentQuestionRunner;
  readonly now?: (() => number) | undefined;
  readonly onProgress?:
    | ((completed: number, total: number) => void)
    | undefined;
}

export interface AgentEvaluationResult {
  readonly results: readonly AnswerQuestionResult[];
  readonly summary: AnswerSummary;
  readonly failures: readonly EvaluationFailure[];
  readonly chunksByQuestionId: ReadonlyMap<string, readonly EvaluationChunk[]>;
}

/**
 * Runs the answer checker against answers produced by an injected runner. The
 * runner is the only model-dependent part; deterministic answer checks remain
 * identical for mock-model tests and live runs.
 */
export async function evaluateAgentAnswers({
  questions,
  runQuestion,
  now = Date.now,
  onProgress,
}: AgentEvaluationOptions): Promise<AgentEvaluationResult> {
  const results: AnswerQuestionResult[] = [];
  const failures: EvaluationFailure[] = [];
  const chunksByQuestionId = new Map<string, readonly EvaluationChunk[]>();

  let completed = 0;
  for (const question of questions) {
    const startedAt = now();
    let answer = '';
    let chunks: readonly EvaluationChunk[] = [];
    let retrievalCalled = false;
    let error: SafeEvaluationError | undefined;

    try {
      const run = await runQuestion(question);
      answer = run.answer;
      chunks = run.retrievedChunks;
      retrievalCalled = run.retrievalCalled;
      error = run.answerError;
    } catch (caught) {
      error = failureFromError(question, 'answer', caught).error;
    }

    chunksByQuestionId.set(question.id, chunks);
    const evaluation = evaluateAnswer({ question, answer, chunks });
    const result: AnswerQuestionResult = {
      questionId: question.id,
      restaurantId: question.restaurantId,
      scenario: question.scenario,
      topics: question.topics,
      answerKind: question.answerKind,
      expectedUncertainty: question.expectedUncertainty,
      answer,
      retrievalCalled,
      retrievedChunks: chunks.length,
      latencyMs: Math.max(0, now() - startedAt),
      evaluation,
      ...(error !== undefined ? { error } : {}),
    };
    results.push(result);

    if (error !== undefined) {
      failures.push({
        questionId: question.id,
        restaurantId: question.restaurantId,
        scenario: question.scenario,
        phase: 'answer',
        error,
      });
    }

    completed += 1;
    onProgress?.(completed, questions.length);
  }

  return {
    results,
    summary: summarizeAnswers(results),
    failures,
    chunksByQuestionId,
  };
}
