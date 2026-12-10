import { describe, expect, it, vi } from 'vitest';
import { evaluateAgentAnswers } from '../../evaluation/agent-evaluator.js';
import { evaluateRetrieval } from '../../evaluation/retrieval-evaluator.js';
import { makeChunk, makeQuestion } from './fixtures.js';

describe('retrieval evaluation runner', () => {
  it('runs each question and aggregates the results', async () => {
    const questions = [
      makeQuestion({ id: 'q1', question: 'First?' }),
      makeQuestion({ id: 'q2', question: 'Second?' }),
    ];
    const search = vi.fn(async (restaurantId: string, query: string) =>
      query === 'First?' ? [makeChunk()] : [],
    );
    const progress = vi.fn();

    const result = await evaluateRetrieval({
      questions,
      search,
      topK: 5,
      minSimilarity: 0.35,
      now: (() => {
        let value = 0;
        return () => {
          value += 10;
          return value;
        };
      })(),
      onProgress: progress,
    });

    expect(search).toHaveBeenCalledTimes(2);
    expect(search).toHaveBeenCalledWith('tablemate_bistro', 'First?', {
      topK: 5,
      minSimilarity: 0.35,
    });
    expect(result.results).toHaveLength(2);
    expect(result.results[0]?.hit).toBe(true);
    expect(result.results[1]?.hit).toBe(false);
    expect(result.summary.questionCount).toBe(2);
    expect(result.failures).toEqual([]);
    expect(result.chunksByQuestionId.get('q1')).toHaveLength(1);
    expect(progress).toHaveBeenLastCalledWith(2, 2);
  });

  it('isolates one failed search and continues the run', async () => {
    const questions = [
      makeQuestion({ id: 'ok', question: 'OK?' }),
      makeQuestion({ id: 'bad', question: 'Bad?' }),
    ];
    const result = await evaluateRetrieval({
      questions,
      search: async (_restaurantId, query) => {
        if (query === 'Bad?') {
          throw Object.assign(new Error('provider secret'), {
            code: 'RETRIEVAL_EMBEDDING_FAILED',
            retryable: true,
          });
        }
        return [makeChunk()];
      },
      topK: 5,
      minSimilarity: 0.35,
      now: () => 0,
    });

    expect(result.results[0]?.error).toBeUndefined();
    expect(result.results[1]?.error).toEqual({
      code: 'RETRIEVAL_EMBEDDING_FAILED',
      retryable: true,
    });
    expect(result.summary.errorCount).toBe(1);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]?.questionId).toBe('bad');
    expect(JSON.stringify(result.failures)).not.toContain('provider secret');
    expect(result.chunksByQuestionId.get('bad')).toEqual([]);
  });
});

describe('agent answer evaluation runner', () => {
  it('evaluates injected answers and records tool use', async () => {
    const questions = [
      makeQuestion({ id: 'q1', question: 'Policy?' }),
    ];
    const result = await evaluateAgentAnswers({
      questions,
      runQuestion: async () => ({
        answer: 'The policy is documented.',
        retrievedChunks: [makeChunk()],
        retrievalCalled: true,
      }),
      now: (() => {
        let value = 0;
        return () => {
          value += 5;
          return value;
        };
      })(),
    });

    expect(result.results).toHaveLength(1);
    expect(result.results[0]?.evaluation.completeness).toBe(1);
    expect(result.results[0]?.retrievalCalled).toBe(true);
    expect(result.summary.retrievalCalledRate).toBe(1);
    expect(result.failures).toEqual([]);
  });

  it('records a runner failure without throwing', async () => {
    const result = await evaluateAgentAnswers({
      questions: [makeQuestion({ id: 'q1' })],
      runQuestion: async () => {
        throw Object.assign(new Error('model secret'), {
          code: 'MODEL_ERROR',
          retryable: true,
        });
      },
      now: () => 0,
    });

    expect(result.results[0]?.answer).toBe('');
    expect(result.results[0]?.error).toEqual({
      code: 'MODEL_ERROR',
      retryable: true,
    });
    expect(result.summary.errorCount).toBe(1);
    expect(result.failures).toHaveLength(1);
    expect(JSON.stringify(result.failures)).not.toContain('model secret');
  });

  it('records a runner-level answer error and still evaluates the safe text', async () => {
    const result = await evaluateAgentAnswers({
      questions: [makeQuestion({ id: 'q1' })],
      runQuestion: async () => ({
        answer: 'I could not reach the menu assistant just now.',
        retrievedChunks: [],
        retrievalCalled: false,
        answerError: { code: 'MODEL_ERROR', retryable: true },
      }),
      now: () => 0,
    });

    expect(result.results[0]?.error?.code).toBe('MODEL_ERROR');
    expect(result.summary.errorCount).toBe(1);
    expect(result.summary.relevanceRate).toBe(0);
  });
});
