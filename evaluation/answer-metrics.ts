import type {
  AnswerBucket,
  AnswerQuestionResult,
  AnswerSummary,
} from './domain.js';
import { mean, percentile, roundMetric } from './text.js';

export function emptyAnswerBucket(): AnswerBucket {
  return {
    questionCount: 0,
    errorCount: 0,
    completeness: 0,
    correctness: 0,
    faithfulness: 0,
    groundedness: 0,
    relevanceRate: 0,
    hallucinationRate: 0,
    appropriateUncertaintyRate: 0,
  };
}

export function answerBucket(
  results: readonly AnswerQuestionResult[],
): AnswerBucket {
  if (results.length === 0) {
    return emptyAnswerBucket();
  }

  const uncertaintyQuestions = results.filter(
    (result) => result.expectedUncertainty,
  );

  return {
    questionCount: results.length,
    errorCount: results.filter((result) => result.error !== undefined).length,
    completeness: roundMetric(
      mean(results.map((result) => result.evaluation.completeness)),
    ),
    correctness: roundMetric(
      mean(results.map((result) => result.evaluation.correctness)),
    ),
    faithfulness: roundMetric(
      mean(results.map((result) => result.evaluation.faithfulness)),
    ),
    groundedness: roundMetric(
      mean(results.map((result) => result.evaluation.groundedness)),
    ),
    relevanceRate: roundMetric(
      mean(results.map((result) => (result.evaluation.relevant ? 1 : 0))),
    ),
    hallucinationRate: roundMetric(
      mean(results.map((result) => (result.evaluation.hallucination ? 1 : 0))),
    ),
    appropriateUncertaintyRate: roundMetric(
      uncertaintyQuestions.length === 0
        ? 0
        : mean(
            uncertaintyQuestions.map((result) =>
              result.evaluation.appropriateUncertainty ? 1 : 0,
            ),
          ),
    ),
  };
}

function groupedAnswerBuckets(
  results: readonly AnswerQuestionResult[],
  keyFor: (result: AnswerQuestionResult) => readonly string[],
): Readonly<Record<string, AnswerBucket>> {
  const groups = new Map<string, AnswerQuestionResult[]>();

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
      .map(([key, group]) => [key, answerBucket(group)]),
  );
}

export function summarizeAnswers(
  results: readonly AnswerQuestionResult[],
): AnswerSummary {
  const latencies = results.map((result) => result.latencyMs);

  return {
    questionCount: results.length,
    errorCount: results.filter((result) => result.error !== undefined).length,
    retrievalCalledRate: roundMetric(
      mean(results.map((result) => (result.retrievalCalled ? 1 : 0))),
    ),
    completeness: roundMetric(
      mean(results.map((result) => result.evaluation.completeness)),
    ),
    correctness: roundMetric(
      mean(results.map((result) => result.evaluation.correctness)),
    ),
    faithfulness: roundMetric(
      mean(results.map((result) => result.evaluation.faithfulness)),
    ),
    groundedness: roundMetric(
      mean(results.map((result) => result.evaluation.groundedness)),
    ),
    relevanceRate: roundMetric(
      mean(results.map((result) => (result.evaluation.relevant ? 1 : 0))),
    ),
    hallucinationRate: roundMetric(
      mean(results.map((result) => (result.evaluation.hallucination ? 1 : 0))),
    ),
    appropriateUncertaintyRate: answerBucket(results)
      .appropriateUncertaintyRate,
    latencyMs: {
      mean: roundMetric(mean(latencies)),
      p50: roundMetric(percentile(latencies, 0.5)),
      p95: roundMetric(percentile(latencies, 0.95)),
    },
    byRestaurant: groupedAnswerBuckets(results, (result) => [
      result.restaurantId,
    ]),
    byScenario: groupedAnswerBuckets(results, (result) => [result.scenario]),
    byTopic: groupedAnswerBuckets(results, (result) => result.topics),
  };
}
