import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
import type { AnswerQuestionResult, JudgeScore } from '../../evaluation/domain.js';
import {
  judgeAnswer,
  judgeAnswers,
  summarizeJudge,
} from '../../evaluation/judge.js';
import { makeChunk, makeQuestion } from './fixtures.js';

type MockResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;

function textResponse(text: string): MockResult {
  return {
    content: [{ type: 'text', text }],
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 2, text: 2, reasoning: 0 },
    },
    warnings: [],
  };
}

const SCORE: JudgeScore = {
  correctness: 5,
  faithfulness: 4,
  completeness: 3,
  relevance: 5,
  hallucination: false,
  uncertainty: 'appropriate',
  rationale: 'Grounded in the retrieved policy.',
};

function answerResult(): AnswerQuestionResult {
  return {
    questionId: 'test_question',
    restaurantId: 'tablemate_bistro',
    scenario: 'answerable',
    topics: ['policies'],
    answerKind: 'direct',
    expectedUncertainty: false,
    answer: 'The policy is documented.',
    retrievalCalled: true,
    retrievedChunks: 1,
    latencyMs: 1,
    evaluation: {
      matchedFacts: ['The policy is documented.'],
      missingFacts: [],
      forbiddenMatches: [],
      unsupportedFacts: [],
      uncertaintyPresent: false,
      completeness: 1,
      correctness: 1,
      faithfulness: 1,
      groundedness: 1,
      hallucination: false,
      relevant: true,
      appropriateUncertainty: true,
      unsupportedNumericClaims: [],
    },
  };
}

describe('advisory judge', () => {
  it('parses a structured score without changing deterministic results', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: textResponse(JSON.stringify(SCORE)),
    });

    const result = await judgeAnswer({
      model,
      question: makeQuestion(),
      answer: 'The policy is documented.',
      context: 'The policy is documented.',
    });

    expect(result.error).toBeUndefined();
    expect(result.score).toEqual(SCORE);
  });

  it('maps a judge failure to a safe error without leaking provider text', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error('provider secret at C:\\private\\judge.js');
      },
    });

    const result = await judgeAnswer({
      model,
      question: makeQuestion(),
      answer: 'The policy is documented.',
      context: 'The policy is documented.',
    });

    expect(result.score).toBeUndefined();
    expect(result.error).toBeDefined();
    expect(JSON.stringify(result.error)).not.toContain('secret');
    expect(JSON.stringify(result.error)).not.toContain('judge.js');
  });

  it('records a missing question as a safe judge error', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: textResponse(JSON.stringify(SCORE)),
    });

    const result = await judgeAnswers({
      model,
      results: [answerResult()],
      questionsById: new Map(),
      chunksByQuestionId: new Map([
        ['test_question', [makeChunk()]],
      ]),
    });

    expect(result.results[0]?.score).toBeUndefined();
    expect(result.results[0]?.error?.code).toBe('QUESTION_NOT_FOUND');
    expect(result.summary.errorCount).toBe(1);
  });

  it('summarizes only scored results and treats missing scores as errors', () => {
    const summary = summarizeJudge([
      { questionId: 'a', score: SCORE },
      { questionId: 'b', error: { code: 'JUDGE_FAILED', retryable: false } },
    ]);

    expect(summary.questionCount).toBe(2);
    expect(summary.errorCount).toBe(1);
    expect(summary.correctness).toBe(5);
    expect(summary.faithfulness).toBe(4);
    expect(summary.completeness).toBe(3);
    expect(summary.relevance).toBe(5);
    expect(summary.hallucinationRate).toBe(0);
    expect(summary.uncertaintyRate).toBe(1);
  });

  it('returns zeroed scores when every judge call failed', () => {
    const summary = summarizeJudge([
      { questionId: 'a', error: { code: 'JUDGE_FAILED', retryable: false } },
    ]);

    expect(summary.questionCount).toBe(1);
    expect(summary.errorCount).toBe(1);
    expect(summary.correctness).toBe(0);
    expect(summary.uncertaintyRate).toBe(0);
  });
});
