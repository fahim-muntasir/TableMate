import { describe, expect, it } from 'vitest';
import {
  REQUIRED_SCENARIOS,
  REQUIRED_TOPICS,
  datasetCounts,
  loadEvaluationDataset,
  validateDatasetAgainstSeed,
} from '../../evaluation/dataset.js';
import { evaluationDatasetSchema } from '../../evaluation/domain.js';

describe('RAG evaluation dataset', () => {
  const loaded = loadEvaluationDataset();

  it('is a versioned, repeatable dataset with a stable hash', () => {
    expect(loaded.dataset.schemaVersion).toBe('1.0');
    expect(loaded.dataset.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(loaded.dataset.questions.length).toBeGreaterThanOrEqual(50);
    expect(loaded.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('covers both demo restaurants and every required scenario', () => {
    const counts = datasetCounts(loaded.dataset);
    expect(counts.restaurants['tablemate_bistro']).toBeGreaterThanOrEqual(20);
    expect(counts.restaurants['spice_garden']).toBeGreaterThanOrEqual(20);

    for (const scenario of REQUIRED_SCENARIOS) {
      expect(counts.scenarios[scenario]).toBeGreaterThanOrEqual(1);
    }
  });

  it('covers the required topic buckets', () => {
    const counts = datasetCounts(loaded.dataset);
    for (const topic of REQUIRED_TOPICS) {
      expect(counts.topics[topic]).toBeGreaterThanOrEqual(1);
    }
  });

  it('grounds every expected fact and document key in the seed data', () => {
    expect(validateDatasetAgainstSeed(loaded.dataset)).toEqual([]);
  });

  it('rejects duplicate question IDs and duplicate question text', () => {
    const candidate = structuredClone(loaded.dataset);
    const first = candidate.questions[0];
    expect(first).toBeDefined();
    if (first === undefined) {
      return;
    }

    candidate.questions.push({ ...first, id: 'duplicate_id' });
    expect(evaluationDatasetSchema.safeParse(candidate).success).toBe(false);

    candidate.questions.pop();
    candidate.questions.push({ ...first });
    expect(evaluationDatasetSchema.safeParse(candidate).success).toBe(false);
  });

  it('rejects a cross-restaurant case that expects a found answer', () => {
    const candidate = structuredClone(loaded.dataset);
    const crossRestaurant = candidate.questions.find(
      (question) => question.scenario === 'cross_restaurant',
    );
    expect(crossRestaurant).toBeDefined();
    if (crossRestaurant === undefined) {
      return;
    }

    crossRestaurant.answerKind = 'direct';
    crossRestaurant.expectedUncertainty = false;
    expect(evaluationDatasetSchema.safeParse(candidate).success).toBe(false);
  });

  it('detects seed drift in expected facts', () => {
    const candidate = structuredClone(loaded.dataset);
    const first = candidate.questions[0];
    const fact = first?.expectedFacts[0];
    expect(fact).toBeDefined();
    if (fact === undefined) {
      return;
    }

    fact.text = 'This sentence is not present in the seeded documents.';
    const issues = validateDatasetAgainstSeed(candidate);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0]?.questionId).toBe(first?.id);
  });
});
