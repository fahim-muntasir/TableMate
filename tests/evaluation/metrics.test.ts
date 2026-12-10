import { describe, expect, it } from 'vitest';
import {
  evaluateRetrievalQuestion,
  summarizeRetrieval,
} from '../../evaluation/metrics.js';
import { makeChunk, makeQuestion } from './fixtures.js';

describe('retrieval metrics', () => {
  it('scores precision, recall, MRR, and hit rate by document key', () => {
    const question = makeQuestion({
      expectedDocumentKeys: ['doc_a', 'doc_b'],
    });
    const result = evaluateRetrievalQuestion({
      question,
      chunks: [
        makeChunk({ chunkId: 'c0', documentKey: 'other' }),
        makeChunk({ chunkId: 'c1', documentKey: 'doc_b', chunkIndex: 0 }),
        makeChunk({ chunkId: 'c2', documentKey: 'doc_a', chunkIndex: 0 }),
      ],
      latencyMs: 12,
    });

    expect(result.relevantReturned).toBe(2);
    expect(result.expectedCount).toBe(2);
    expect(result.retrievedCount).toBe(3);
    expect(result.precision).toBeCloseTo(2 / 3);
    expect(result.recall).toBe(1);
    expect(result.reciprocalRank).toBeCloseTo(1 / 2);
    expect(result.hit).toBe(true);
    expect(result.retrievedDocuments).toEqual(['other', 'doc_b', 'doc_a']);
  });

  it('requires the expected chunk index when one is supplied', () => {
    const question = makeQuestion({
      expectedDocumentKeys: ['doc_a'],
      expectedChunkIndexes: [2],
    });
    const result = evaluateRetrievalQuestion({
      question,
      chunks: [
        makeChunk({ chunkId: 'c0', chunkIndex: 0 }),
        makeChunk({ chunkId: 'c2', chunkIndex: 2 }),
      ],
      latencyMs: 1,
    });

    expect(result.relevantReturned).toBe(1);
    expect(result.recall).toBe(1);
    expect(result.reciprocalRank).toBeCloseTo(1 / 2);
  });

  it('treats an empty result as correct for an unanswerable question', () => {
    const question = makeQuestion({
      id: 'unanswerable',
      scenario: 'unanswerable',
      answerKind: 'not_found',
      expectedUncertainty: true,
      expectedDocumentKeys: [],
      expectedFacts: [],
      forbiddenFacts: ['invented'],
    });
    const result = evaluateRetrievalQuestion({
      question,
      chunks: [],
      latencyMs: 1,
    });

    expect(result.empty).toBe(true);
    expect(result.hit).toBe(true);
    expect(result.precision).toBe(1);
    expect(result.recall).toBe(1);
    expect(result.falsePositive).toBe(false);
  });

  it('flags a returned chunk for an unanswerable question as a false positive', () => {
    const question = makeQuestion({
      id: 'unanswerable',
      scenario: 'unanswerable',
      answerKind: 'not_found',
      expectedUncertainty: true,
      expectedDocumentKeys: [],
      expectedFacts: [],
      forbiddenFacts: ['invented'],
    });
    const result = evaluateRetrievalQuestion({
      question,
      chunks: [makeChunk()],
      latencyMs: 1,
    });

    expect(result.empty).toBe(false);
    expect(result.hit).toBe(false);
    expect(result.falsePositive).toBe(true);
    expect(result.precision).toBe(0);
  });

  it('counts tenant violations without hiding the returned data', () => {
    const result = evaluateRetrievalQuestion({
      question: makeQuestion(),
      chunks: [
        makeChunk({ chunkId: 'own' }),
        makeChunk({ chunkId: 'foreign', restaurantId: 'spice_garden' }),
      ],
      latencyMs: 1,
    });

    expect(result.tenantViolations).toBe(1);
  });

  it('marks malformed chunks as an invalid result and excludes them from scoring', () => {
    const result = evaluateRetrievalQuestion({
      question: makeQuestion(),
      chunks: [
        makeChunk({ chunkId: 'valid' }),
        makeChunk({
          chunkId: 'invalid',
          similarity: Number.NaN,
          content: '',
        }),
      ],
      latencyMs: 1,
    });

    expect(result.invalidResultCount).toBe(1);
    expect(result.retrievedCount).toBe(1);
    expect(result.error?.code).toBe('INVALID_RESULT');
    expect(result.recall).toBe(1);
  });

  it('keeps a failed search as a scored failure instead of throwing', () => {
    const result = evaluateRetrievalQuestion({
      question: makeQuestion(),
      chunks: [],
      latencyMs: 5,
      error: Object.assign(new Error('provider secret'), { code: 'EMBEDDING_FAILED' }),
    });

    expect(result.error).toEqual({ code: 'EMBEDDING_FAILED', retryable: false });
    expect(result.precision).toBe(0);
    expect(result.recall).toBe(0);
    expect(result.hit).toBe(false);
  });

  it('aggregates answerable, unanswerable, restaurant, scenario, and topic buckets', () => {
    const answerable = evaluateRetrievalQuestion({
      question: makeQuestion({
        id: 'answerable',
        topics: ['policies', 'hours'],
      }),
      chunks: [makeChunk()],
      latencyMs: 10,
    });
    const unanswerable = evaluateRetrievalQuestion({
      question: makeQuestion({
        id: 'unanswerable',
        restaurantId: 'spice_garden',
        scenario: 'unanswerable',
        topics: ['missing_information'],
        answerKind: 'not_found',
        expectedUncertainty: true,
        expectedDocumentKeys: [],
        expectedFacts: [],
        forbiddenFacts: ['invented'],
      }),
      chunks: [],
      latencyMs: 30,
    });

    const summary = summarizeRetrieval([answerable, unanswerable]);

    expect(summary.questionCount).toBe(2);
    expect(summary.answerable.questionCount).toBe(1);
    expect(summary.unanswerable.questionCount).toBe(1);
    expect(summary.unanswerable.emptyRate).toBe(1);
    expect(summary.byRestaurant['tablemate_bistro']?.questionCount).toBe(1);
    expect(summary.byRestaurant['spice_garden']?.questionCount).toBe(1);
    expect(summary.byScenario['answerable']?.questionCount).toBe(1);
    expect(summary.byTopic['policies']?.questionCount).toBe(1);
    expect(summary.byTopic['hours']?.questionCount).toBe(1);
    expect(summary.latencyMs.mean).toBe(20);
    expect(summary.latencyMs.p50).toBe(10);
    expect(summary.latencyMs.p95).toBe(30);
  });
});
