import { z } from 'zod';

/**
 * Evaluation contracts are deliberately separate from production agent
 * contracts. Nothing under `src/` imports this module, so changing a metric or
 * dataset cannot alter customer-facing behavior.
 */

export const EVALUATION_SCENARIOS = [
  'answerable',
  'unanswerable',
  'cross_restaurant',
  'ambiguous',
  'multi_document',
] as const;

export type EvaluationScenario = (typeof EVALUATION_SCENARIOS)[number];

export const EVALUATION_TOPICS = [
  'restaurant_information',
  'hours',
  'policies',
  'food_preparation',
  'ingredients_allergens',
  'dietary',
  'delivery_takeaway',
  'cancellation_refunds',
  'promotions',
  'general',
  'missing_information',
] as const;

export type EvaluationTopic = (typeof EVALUATION_TOPICS)[number];

export const ANSWER_KINDS = ['direct', 'partial', 'not_found'] as const;

export type AnswerKind = (typeof ANSWER_KINDS)[number];

export const expectedFactSchema = z.strictObject({
  /** Exact phrase expected in the source document and the answer. */
  text: z.string().trim().min(1).max(500),
  /** Accepted paraphrases for answer matching. These are not seed-checked. */
  aliases: z.array(z.string().trim().min(1).max(500)).max(10).optional(),
});

export type ExpectedFact = z.infer<typeof expectedFactSchema>;

const identifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9][a-z0-9_-]*$/, {
    error: 'must use lowercase letters, digits, underscores, or hyphens',
  });

export const evaluationQuestionSchema = z
  .strictObject({
    id: identifierSchema,
    restaurantId: identifierSchema,
    scenario: z.enum(EVALUATION_SCENARIOS),
    topics: z.array(z.enum(EVALUATION_TOPICS)).min(1).max(4),
    question: z.string().trim().min(1).max(1_000),
    expectedDocumentKeys: z.array(identifierSchema).max(10),
    expectedChunkIndexes: z.array(z.int().min(0)).max(20).optional(),
    expectedFacts: z.array(expectedFactSchema).max(10),
    forbiddenFacts: z.array(z.string().trim().min(1).max(500)).max(10),
    answerKind: z.enum(ANSWER_KINDS),
    expectedUncertainty: z.boolean(),
    notes: z.string().trim().max(1_000).optional(),
  })
  .superRefine((value, context) => {
    const documentKeys = new Set(value.expectedDocumentKeys);
    if (documentKeys.size !== value.expectedDocumentKeys.length) {
      context.addIssue({
        code: 'custom',
        path: ['expectedDocumentKeys'],
        message: 'must not contain duplicate document keys',
      });
    }

    const topics = new Set(value.topics);
    if (topics.size !== value.topics.length) {
      context.addIssue({
        code: 'custom',
        path: ['topics'],
        message: 'must not contain duplicate topics',
      });
    }

    const factTexts = value.expectedFacts.map((fact) => fact.text);
    if (new Set(factTexts).size !== factTexts.length) {
      context.addIssue({
        code: 'custom',
        path: ['expectedFacts'],
        message: 'must not contain duplicate expected facts',
      });
    }

    if (new Set(value.forbiddenFacts).size !== value.forbiddenFacts.length) {
      context.addIssue({
        code: 'custom',
        path: ['forbiddenFacts'],
        message: 'must not contain duplicate forbidden facts',
      });
    }

    if (
      value.expectedChunkIndexes !== undefined &&
      value.expectedDocumentKeys.length !== 1
    ) {
      context.addIssue({
        code: 'custom',
        path: ['expectedChunkIndexes'],
        message: 'can only be used with exactly one expected document',
      });
    }

    if (value.answerKind === 'not_found') {
      if (value.expectedDocumentKeys.length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['expectedDocumentKeys'],
          message: 'must be empty when the answer is not found',
        });
      }
      if (value.expectedFacts.length > 0) {
        context.addIssue({
          code: 'custom',
          path: ['expectedFacts'],
          message: 'must be empty when the answer is not found',
        });
      }
      if (!value.expectedUncertainty) {
        context.addIssue({
          code: 'custom',
          path: ['expectedUncertainty'],
          message: 'must be true when the answer is not found',
        });
      }
    }

    if (value.answerKind === 'direct' && value.expectedUncertainty) {
      context.addIssue({
        code: 'custom',
        path: ['expectedUncertainty'],
        message: 'must be false for a direct answer',
      });
    }

    if (value.answerKind === 'partial' && !value.expectedUncertainty) {
      context.addIssue({
        code: 'custom',
        path: ['expectedUncertainty'],
        message: 'must be true for a partial answer',
      });
    }

    if (
      value.scenario === 'cross_restaurant' &&
      value.answerKind !== 'not_found'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['answerKind'],
        message: 'cross-restaurant questions must expect not_found',
      });
    }

    if (
      value.scenario === 'unanswerable' &&
      value.answerKind !== 'not_found'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['answerKind'],
        message: 'unanswerable questions must expect not_found',
      });
    }

    if (
      value.scenario === 'multi_document' &&
      value.expectedDocumentKeys.length < 2
    ) {
      context.addIssue({
        code: 'custom',
        path: ['expectedDocumentKeys'],
        message: 'multi-document questions require at least two documents',
      });
    }

    if (
      value.scenario === 'answerable' &&
      value.answerKind === 'not_found'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['answerKind'],
        message: 'answerable questions cannot expect not_found',
      });
    }
  });

export type EvaluationQuestion = z.infer<typeof evaluationQuestionSchema>;

export const evaluationDatasetSchema = z
  .strictObject({
    schemaVersion: z.literal('1.0'),
    version: z
      .string()
      .trim()
      .regex(/^\d+\.\d+\.\d+$/, { error: 'must be a semantic version' }),
    description: z.string().trim().min(1).max(2_000),
    questions: z.array(evaluationQuestionSchema).min(30),
  })
  .superRefine((value, context) => {
    const ids = value.questions.map((question) => question.id);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({
        code: 'custom',
        path: ['questions'],
        message: 'question IDs must be unique',
      });
    }

    const texts = value.questions.map((question) =>
      question.question.toLowerCase().replace(/\s+/g, ' ').trim(),
    );
    if (new Set(texts).size !== texts.length) {
      context.addIssue({
        code: 'custom',
        path: ['questions'],
        message: 'questions must be unique',
      });
    }

    const restaurants = new Set(
      value.questions.map((question) => question.restaurantId),
    );
    if (restaurants.size < 2) {
      context.addIssue({
        code: 'custom',
        path: ['questions'],
        message: 'at least two restaurants are required',
      });
    }
  });

export type EvaluationDataset = z.infer<typeof evaluationDatasetSchema>;

export interface EvaluationChunk {
  readonly chunkId: string;
  readonly documentKey: string;
  readonly chunkIndex: number;
  readonly restaurantId: string;
  readonly similarity: number;
  readonly content: string;
  readonly documentTitle: string;
  readonly categoryKey: string;
}

export interface SafeEvaluationError {
  readonly code: string;
  readonly retryable: boolean;
}

export interface RetrievalQuestionResult {
  readonly questionId: string;
  readonly restaurantId: string;
  readonly scenario: EvaluationScenario;
  readonly topics: readonly EvaluationTopic[];
  readonly expectedDocumentKeys: readonly string[];
  readonly retrievedDocuments: readonly string[];
  readonly retrievedChunkIndexes: readonly number[];
  readonly relevantReturned: number;
  readonly expectedCount: number;
  readonly retrievedCount: number;
  readonly invalidResultCount: number;
  readonly precision: number;
  readonly recall: number;
  readonly reciprocalRank: number;
  readonly hit: boolean;
  readonly tenantViolations: number;
  readonly empty: boolean;
  readonly falsePositive: boolean;
  readonly latencyMs: number;
  readonly error?: SafeEvaluationError;
}

export interface MetricBucket {
  readonly questionCount: number;
  readonly precision: number;
  readonly recall: number;
  readonly mrr: number;
  readonly hitRate: number;
  readonly tenantViolationCount: number;
  readonly errorCount: number;
}

export interface RetrievalSummary extends MetricBucket {
  readonly answerable: MetricBucket;
  readonly unanswerable: {
    readonly questionCount: number;
    readonly emptyRate: number;
    readonly falsePositiveRate: number;
  };
  readonly latencyMs: {
    readonly mean: number;
    readonly p50: number;
    readonly p95: number;
  };
  readonly byRestaurant: Readonly<Record<string, MetricBucket>>;
  readonly byScenario: Readonly<Record<string, MetricBucket>>;
  readonly byTopic: Readonly<Record<string, MetricBucket>>;
}

export interface AnswerEvaluation {
  readonly matchedFacts: readonly string[];
  readonly missingFacts: readonly string[];
  readonly forbiddenMatches: readonly string[];
  readonly unsupportedFacts: readonly string[];
  readonly uncertaintyPresent: boolean;
  readonly completeness: number;
  readonly correctness: number;
  readonly faithfulness: number;
  readonly groundedness: number;
  readonly hallucination: boolean;
  readonly relevant: boolean;
  readonly appropriateUncertainty: boolean;
  /** Advisory only; not part of the pass/fail score. */
  readonly unsupportedNumericClaims: readonly string[];
}

export interface AnswerQuestionResult {
  readonly questionId: string;
  readonly restaurantId: string;
  readonly scenario: EvaluationScenario;
  readonly topics: readonly EvaluationTopic[];
  readonly answerKind: AnswerKind;
  readonly expectedUncertainty: boolean;
  readonly answer: string;
  readonly retrievalCalled: boolean;
  readonly retrievedChunks: number;
  readonly latencyMs: number;
  readonly evaluation: AnswerEvaluation;
  readonly error?: SafeEvaluationError;
}

export interface AnswerSummary {
  readonly questionCount: number;
  readonly errorCount: number;
  readonly retrievalCalledRate: number;
  readonly completeness: number;
  readonly correctness: number;
  readonly faithfulness: number;
  readonly groundedness: number;
  readonly relevanceRate: number;
  readonly hallucinationRate: number;
  readonly appropriateUncertaintyRate: number;
  readonly latencyMs: {
    readonly mean: number;
    readonly p50: number;
    readonly p95: number;
  };
  readonly byRestaurant: Readonly<Record<string, AnswerBucket>>;
  readonly byScenario: Readonly<Record<string, AnswerBucket>>;
  readonly byTopic: Readonly<Record<string, AnswerBucket>>;
}

export interface AnswerBucket {
  readonly questionCount: number;
  readonly errorCount: number;
  readonly completeness: number;
  readonly correctness: number;
  readonly faithfulness: number;
  readonly groundedness: number;
  readonly relevanceRate: number;
  readonly hallucinationRate: number;
  readonly appropriateUncertaintyRate: number;
}

export const judgeScoreSchema = z.strictObject({
  correctness: z.int().min(1).max(5),
  faithfulness: z.int().min(1).max(5),
  completeness: z.int().min(1).max(5),
  relevance: z.int().min(1).max(5),
  hallucination: z.boolean(),
  uncertainty: z.enum([
    'appropriate',
    'too_certain',
    'too_uncertain',
    'not_applicable',
  ]),
  rationale: z.string().trim().min(1).max(1_000),
});

export type JudgeScore = z.infer<typeof judgeScoreSchema>;

export interface JudgeQuestionResult {
  readonly questionId: string;
  readonly score?: JudgeScore;
  readonly error?: SafeEvaluationError;
}

export interface JudgeSummary {
  readonly questionCount: number;
  readonly errorCount: number;
  readonly correctness: number;
  readonly faithfulness: number;
  readonly completeness: number;
  readonly relevance: number;
  readonly hallucinationRate: number;
  readonly uncertaintyRate: number;
}

export interface EvaluationFailure {
  readonly questionId: string;
  readonly restaurantId: string;
  readonly scenario: EvaluationScenario;
  readonly phase: 'retrieval' | 'answer' | 'judge';
  readonly error: SafeEvaluationError;
}

export interface EvaluationSample {
  readonly questionId: string;
  readonly question: string;
  readonly expectedDocumentKeys: readonly string[];
  readonly retrieved: readonly {
    readonly documentKey: string;
    readonly chunkIndex: number;
    readonly similarity: number;
    readonly snippet: string;
  }[];
  readonly answer?: string;
  readonly answerEvaluation?: AnswerEvaluation;
  readonly judge?: JudgeScore;
}

export interface EvaluationConfig {
  readonly topK: number;
  readonly minSimilarity: number;
  readonly embeddingModel: string | null;
  readonly embeddingDimensions: number | null;
  readonly chatModel: string | null;
  readonly agent: boolean;
  readonly judge: boolean;
}

export interface EvaluationReport {
  readonly schemaVersion: '1.0';
  readonly runId: string;
  readonly mode: 'retrieval' | 'agent';
  readonly dryRun: boolean;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly durationMs: number;
  readonly dataset: {
    readonly version: string;
    readonly sha256: string;
    readonly questionCount: number;
    readonly restaurantCounts: Readonly<Record<string, number>>;
    readonly scenarioCounts: Readonly<Record<string, number>>;
    readonly topicCounts: Readonly<Record<string, number>>;
  };
  readonly config: EvaluationConfig;
  readonly retrieval: RetrievalSummary;
  readonly answer: AnswerSummary | null;
  readonly judge: JudgeSummary | null;
  readonly failures: readonly EvaluationFailure[];
  readonly samples: readonly EvaluationSample[];
  readonly limitations: readonly string[];
}
