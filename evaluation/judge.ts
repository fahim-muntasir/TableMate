import { generateObject, type LanguageModel } from 'ai';
import type {
  AnswerQuestionResult,
  EvaluationQuestion,
  JudgeQuestionResult,
  JudgeSummary,
  SafeEvaluationError,
} from './domain.js';
import { judgeScoreSchema, type JudgeScore } from './domain.js';
import { safeError } from './metrics.js';
import { mean, roundMetric, safeSnippet } from './text.js';

/**
 * The judge is supplementary. It never changes deterministic pass/fail results
 * and is only invoked by an explicit `--judge` evaluation flag.
 */
export const JUDGE_SYSTEM_PROMPT = [
  'You are an evaluation judge for a restaurant knowledge assistant.',
  'Score the answer against the expected facts and the retrieved context only.',
  'Do not use outside knowledge. Do not reward confident guesses.',
  'A hallucination is a claim that is absent from the retrieved context or contradicts it.',
  'For questions where the expected answer is not found, appropriate uncertainty is correct.',
  'Return only the structured object requested by the schema.',
].join(' ');

export interface JudgeAnswerOptions {
  readonly model: LanguageModel;
  readonly question: EvaluationQuestion;
  readonly answer: string;
  readonly context: string;
}

export interface JudgeAnswerResult {
  readonly score?: JudgeScore;
  readonly error?: SafeEvaluationError;
}

export async function judgeAnswer({
  model,
  question,
  answer,
  context,
}: JudgeAnswerOptions): Promise<JudgeAnswerResult> {
  const expectedFacts = question.expectedFacts.map((fact) => fact.text);
  const forbiddenFacts = question.forbiddenFacts;

  try {
    const result = await generateObject({
      model,
      schema: judgeScoreSchema,
      system: JUDGE_SYSTEM_PROMPT,
      temperature: 0,
      maxRetries: 0,
      prompt: [
        `Question: ${question.question}`,
        `Expected answer kind: ${question.answerKind}`,
        `Expected facts: ${expectedFacts.length > 0 ? expectedFacts.join(' | ') : '(none - information is unavailable)'}`,
        `Forbidden claims: ${forbiddenFacts.length > 0 ? forbiddenFacts.join(' | ') : '(none)'}`,
        `Retrieved context: ${safeSnippet(context, 6_000)}`,
        `Assistant answer: ${safeSnippet(answer, 2_000)}`,
        'Score correctness, faithfulness, completeness, and relevance from 1 to 5.',
        'Flag hallucination when the answer asserts an unsupported claim.',
        'Classify uncertainty as appropriate, too_certain, too_uncertain, or not_applicable.',
      ].join('\n'),
    });

    return { score: result.object };
  } catch (error) {
    return { error: safeError(error) };
  }
}

export function summarizeJudge(
  results: readonly JudgeQuestionResult[],
): JudgeSummary {
  const scored = results.filter(
    (result): result is JudgeQuestionResult & { readonly score: JudgeScore } =>
      result.score !== undefined,
  );

  if (scored.length === 0) {
    return {
      questionCount: results.length,
      errorCount: results.length,
      correctness: 0,
      faithfulness: 0,
      completeness: 0,
      relevance: 0,
      hallucinationRate: 0,
      uncertaintyRate: 0,
    };
  }

  return {
    questionCount: results.length,
    errorCount: results.filter((result) => result.error !== undefined).length,
    correctness: roundMetric(
      mean(scored.map((result) => result.score.correctness)),
    ),
    faithfulness: roundMetric(
      mean(scored.map((result) => result.score.faithfulness)),
    ),
    completeness: roundMetric(
      mean(scored.map((result) => result.score.completeness)),
    ),
    relevance: roundMetric(mean(scored.map((result) => result.score.relevance))),
    hallucinationRate: roundMetric(
      mean(scored.map((result) => (result.score.hallucination ? 1 : 0))),
    ),
    uncertaintyRate: roundMetric(
      mean(
        scored.map((result) =>
          result.score.uncertainty === 'appropriate' ||
          result.score.uncertainty === 'not_applicable'
            ? 1
            : 0,
        ),
      ),
    ),
  };
}

export interface JudgeQuestionsOptions {
  readonly model: LanguageModel;
  readonly results: readonly AnswerQuestionResult[];
  readonly questionsById: ReadonlyMap<string, EvaluationQuestion>;
  readonly chunksByQuestionId: ReadonlyMap<
    string,
    readonly { readonly content: string }[]
  >;
}

export interface JudgeQuestionsResult {
  readonly results: readonly JudgeQuestionResult[];
  readonly summary: JudgeSummary;
}

export async function judgeAnswers({
  model,
  results,
  questionsById,
  chunksByQuestionId,
}: JudgeQuestionsOptions): Promise<JudgeQuestionsResult> {
  const judged: JudgeQuestionResult[] = [];

  for (const result of results) {
    const question = questionsById.get(result.questionId);
    if (question === undefined) {
      judged.push({
        questionId: result.questionId,
        error: { code: 'QUESTION_NOT_FOUND', retryable: false },
      });
      continue;
    }

    const context = (chunksByQuestionId.get(result.questionId) ?? [])
      .map((chunk) => chunk.content)
      .join('\n\n');
    const answer = await judgeAnswer({
      model,
      question,
      answer: result.answer,
      context,
    });

    if (answer.score !== undefined) {
      judged.push({ questionId: result.questionId, score: answer.score });
    } else {
      judged.push({
        questionId: result.questionId,
        error: answer.error ?? { code: 'JUDGE_FAILED', retryable: false },
      });
    }
  }

  return { results: judged, summary: summarizeJudge(judged) };
}
