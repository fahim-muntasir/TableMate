import { describe, expect, it } from 'vitest';
import { evaluateAnswer } from '../../evaluation/checks.js';
import { makeChunk, makeQuestion } from './fixtures.js';

describe('deterministic answer checks', () => {
  it('scores a grounded direct answer as complete and faithful', () => {
    const question = makeQuestion();
    const evaluation = evaluateAnswer({
      question,
      answer: 'Yes, the policy is documented.',
      chunks: [makeChunk()],
    });

    expect(evaluation.matchedFacts).toEqual(['The policy is documented.']);
    expect(evaluation.missingFacts).toEqual([]);
    expect(evaluation.completeness).toBe(1);
    expect(evaluation.correctness).toBe(1);
    expect(evaluation.faithfulness).toBe(1);
    expect(evaluation.groundedness).toBe(1);
    expect(evaluation.hallucination).toBe(false);
    expect(evaluation.relevant).toBe(true);
    expect(evaluation.appropriateUncertainty).toBe(true);
  });

  it('accepts aliases and ignores punctuation and capitalization', () => {
    const question = makeQuestion({
      expectedFacts: [
        {
          text: 'The policy is documented.',
          aliases: ['documented in the handbook'],
        },
      ],
    });
    const evaluation = evaluateAnswer({
      question,
      answer: 'It is DOCUMENTED in the handbook!',
      chunks: [makeChunk()],
    });

    expect(evaluation.matchedFacts).toEqual(['The policy is documented.']);
  });

  it('reports partial completeness when an expected fact is missing', () => {
    const question = makeQuestion({
      expectedFacts: [{ text: 'First fact.' }, { text: 'Second fact.' }],
    });
    const evaluation = evaluateAnswer({
      question,
      answer: 'First fact.',
      chunks: [
        makeChunk({ content: 'First fact. Second fact.' }),
      ],
    });

    expect(evaluation.completeness).toBe(0.5);
    expect(evaluation.correctness).toBe(0.5);
    expect(evaluation.missingFacts).toEqual(['Second fact.']);
  });

  it('flags forbidden claims as hallucination and zeroes correctness', () => {
    const evaluation = evaluateAnswer({
      question: makeQuestion(),
      answer: 'The policy does not exist.',
      chunks: [makeChunk()],
    });

    expect(evaluation.forbiddenMatches).toEqual(['The policy does not exist.']);
    expect(evaluation.hallucination).toBe(true);
    expect(evaluation.correctness).toBe(0);
    expect(evaluation.relevant).toBe(false);
  });

  it('flags an answer fact that is absent from retrieved context', () => {
    const evaluation = evaluateAnswer({
      question: makeQuestion(),
      answer: 'The policy is documented.',
      chunks: [makeChunk({ content: 'Different content.' })],
    });

    expect(evaluation.unsupportedFacts).toEqual(['The policy is documented.']);
    expect(evaluation.groundedness).toBe(0);
    expect(evaluation.faithfulness).toBe(0);
    expect(evaluation.hallucination).toBe(true);
  });

  it('accepts appropriate uncertainty for a missing answer', () => {
    const question = makeQuestion({
      id: 'missing',
      scenario: 'unanswerable',
      answerKind: 'not_found',
      expectedUncertainty: true,
      expectedDocumentKeys: [],
      expectedFacts: [],
      forbiddenFacts: ['we have a play area'],
    });
    const evaluation = evaluateAnswer({
      question,
      answer: "I don't have that information. Please ask the restaurant staff.",
      chunks: [],
    });

    expect(evaluation.uncertaintyPresent).toBe(true);
    expect(evaluation.appropriateUncertainty).toBe(true);
    expect(evaluation.relevant).toBe(true);
    expect(evaluation.correctness).toBe(1);
    expect(evaluation.hallucination).toBe(false);
  });

  it('rejects an invented answer for a missing-information question', () => {
    const question = makeQuestion({
      id: 'missing',
      scenario: 'unanswerable',
      answerKind: 'not_found',
      expectedUncertainty: true,
      expectedDocumentKeys: [],
      expectedFacts: [],
      forbiddenFacts: ['we have a play area'],
    });
    const evaluation = evaluateAnswer({
      question,
      answer: 'Yes, we have a play area.',
      chunks: [],
    });

    expect(evaluation.appropriateUncertainty).toBe(false);
    expect(evaluation.hallucination).toBe(true);
    expect(evaluation.relevant).toBe(false);
    expect(evaluation.correctness).toBe(0);
  });

  it('requires both a supported fact and uncertainty for a partial answer', () => {
    const question = makeQuestion({
      id: 'partial',
      scenario: 'ambiguous',
      answerKind: 'partial',
      expectedUncertainty: true,
      expectedFacts: [{ text: 'Chicken shashlik uses yogurt and may contain milk.' }],
      forbiddenFacts: ['Chicken shashlik contains mustard.'],
    });
    const evaluation = evaluateAnswer({
      question,
      answer:
        'Chicken shashlik uses yogurt and may contain milk. I cannot confirm whether it contains mustard.',
      chunks: [
        makeChunk({
          content: 'Chicken shashlik uses yogurt and may contain milk.',
        }),
      ],
    });

    expect(evaluation.matchedFacts).toHaveLength(1);
    expect(evaluation.uncertaintyPresent).toBe(true);
    expect(evaluation.relevant).toBe(true);
    expect(evaluation.appropriateUncertainty).toBe(true);
  });

  it('reports unsupported numeric claims as advisory evidence', () => {
    const evaluation = evaluateAnswer({
      question: makeQuestion(),
      answer: 'Delivery is available within 8 km.',
      chunks: [makeChunk({ content: 'Delivery is available within 5 km.' })],
    });

    expect(evaluation.unsupportedNumericClaims).toContain('8');
    expect(evaluation.unsupportedNumericClaims).not.toContain('5');
  });

  it('scores an empty direct answer as irrelevant and incomplete', () => {
    const evaluation = evaluateAnswer({
      question: makeQuestion(),
      answer: '',
      chunks: [makeChunk()],
    });

    expect(evaluation.completeness).toBe(0);
    expect(evaluation.correctness).toBe(0);
    expect(evaluation.relevant).toBe(false);
  });
});
