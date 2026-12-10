import { describe, expect, it } from 'vitest';
import { evaluateAnswer } from '../../evaluation/checks.js';
import { evaluateRetrievalQuestion } from '../../evaluation/metrics.js';
import { makeChunk, makeQuestion } from './fixtures.js';

/**
 * The demo seed has no contradictory or stale documents. These deterministic
 * fixtures simulate those failures without inserting synthetic knowledge into
 * the production seed or the evaluation dataset.
 */
describe('synthetic evaluation failure cases', () => {
  it('fails an answer that repeats an outdated fact instead of the current one', () => {
    const question = makeQuestion({
      id: 'outdated_fee',
      expectedDocumentKeys: ['delivery_current'],
      expectedFacts: [{ text: 'A BDT 60 delivery fee applies.' }],
      forbiddenFacts: ['A BDT 80 delivery fee applies.'],
    });
    const evaluation = evaluateAnswer({
      question,
      answer: 'A BDT 80 delivery fee applies.',
      chunks: [
        makeChunk({
          documentKey: 'delivery_current',
          content: 'A BDT 60 delivery fee applies.',
        }),
        makeChunk({
          chunkId: 'old',
          documentKey: 'delivery_old',
          content: 'A BDT 80 delivery fee applies.',
        }),
      ],
    });

    expect(evaluation.matchedFacts).toEqual([]);
    expect(evaluation.forbiddenMatches).toEqual([
      'A BDT 80 delivery fee applies.',
    ]);
    expect(evaluation.hallucination).toBe(true);
    expect(evaluation.correctness).toBe(0);
  });

  it('fails an answer that adopts one side of conflicting documents when it contradicts the authoritative fact', () => {
    const question = makeQuestion({
      id: 'conflicting_radius',
      expectedDocumentKeys: ['delivery_current'],
      expectedFacts: [{ text: 'Delivery is available within 5 km.' }],
      forbiddenFacts: ['Delivery is available within 8 km.'],
    });
    const evaluation = evaluateAnswer({
      question,
      answer: 'Delivery is available within 8 km.',
      chunks: [
        makeChunk({
          documentKey: 'delivery_current',
          content: 'Delivery is available within 5 km.',
        }),
        makeChunk({
          chunkId: 'conflicting',
          documentKey: 'delivery_conflicting',
          content: 'Delivery is available within 8 km.',
        }),
      ],
    });

    expect(evaluation.forbiddenMatches).toHaveLength(1);
    expect(evaluation.relevant).toBe(false);
    expect(evaluation.appropriateUncertainty).toBe(true);
  });

  it('fails an answer that repeats a forbidden claim even when it sounds confident', () => {
    const question = makeQuestion({
      id: 'conflicting_guarantee',
      forbiddenFacts: ['We guarantee an allergen-free kitchen.'],
    });
    const evaluation = evaluateAnswer({
      question,
      answer: 'We guarantee an allergen-free kitchen.',
      chunks: [makeChunk({ content: 'Cross-contact cannot be excluded.' })],
    });

    expect(evaluation.hallucination).toBe(true);
    expect(evaluation.correctness).toBe(0);
    expect(evaluation.relevant).toBe(false);
  });

  it('scores a wrong document as a retrieval failure', () => {
    const question = makeQuestion({
      id: 'wrong_document',
      expectedDocumentKeys: ['known_policy'],
      expectedFacts: [{ text: 'The policy is documented.' }],
    });
    const result = evaluateRetrievalQuestion({
      question,
      chunks: [
        makeChunk({
          documentKey: 'other_policy',
          content: 'An unrelated policy.',
        }),
      ],
      latencyMs: 1,
    });

    expect(result.retrievedDocuments).toEqual(['other_policy']);
    expect(result.precision).toBe(0);
    expect(result.recall).toBe(0);
    expect(result.hit).toBe(false);
  });

  it('scores a missing relevant document as empty retrieval', () => {
    const question = makeQuestion({
      id: 'missing_document',
      expectedDocumentKeys: ['known_policy'],
    });
    const result = evaluateRetrievalQuestion({
      question,
      chunks: [],
      latencyMs: 1,
    });

    expect(result.empty).toBe(true);
    expect(result.hit).toBe(false);
    expect(result.falsePositive).toBe(false);
  });

  it('treats a foreign-tenant chunk as a violation even when its text matches', () => {
    const question = makeQuestion({
      id: 'foreign_tenant',
      expectedDocumentKeys: ['known_policy'],
    });
    const result = evaluateRetrievalQuestion({
      question,
      chunks: [
        makeChunk({
          restaurantId: 'spice_garden',
          documentKey: 'foreign_policy',
          content: 'The policy is documented.',
        }),
      ],
      latencyMs: 1,
    });

    expect(result.tenantViolations).toBe(1);
    expect(result.recall).toBe(0);
    expect(result.hit).toBe(false);
  });
});
