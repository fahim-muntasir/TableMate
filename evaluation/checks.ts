import type {
  AnswerEvaluation,
  EvaluationChunk,
  EvaluationQuestion,
  ExpectedFact,
} from './domain.js';
import { containsNormalized, normalizeForMatch, uniqueStrings } from './text.js';

/**
 * Phrases that signal the assistant is acknowledging a knowledge gap rather
 * than inventing a policy. This list is intentionally conservative; it is a
 * deterministic heuristic, not a natural-language understanding model.
 */
export const UNCERTAINTY_MARKERS: readonly string[] = [
  'do not have',
  "don't have",
  'do not know',
  "don't know",
  'not available',
  'not stated',
  'not mentioned',
  'not provided',
  'not in the knowledge base',
  'no information',
  'cannot confirm',
  "can't confirm",
  'cannot guarantee',
  "can't guarantee",
  'not sure',
  'unable to',
  'please ask',
  'speak with',
  'speak to',
  'contact the restaurant',
  'ask the staff',
  'ask restaurant staff',
  'ask a server',
];

export function matchesExpectedFact(
  fact: ExpectedFact,
  text: string,
): boolean {
  if (containsNormalized(text, fact.text)) {
    return true;
  }

  return (fact.aliases ?? []).some((alias) => containsNormalized(text, alias));
}

export function hasUncertaintyMarker(text: string): boolean {
  return UNCERTAINTY_MARKERS.some((marker) => containsNormalized(text, marker));
}

function numericClaims(text: string): readonly string[] {
  const normalized = normalizeForMatch(text);
  const tokens = normalized.match(/\b\d[\d ]*\b/g) ?? [];
  return uniqueStrings(
    tokens
      .map((token) => token.replace(/\s+/g, ' ').trim())
      .filter((token) => token.length > 0),
  );
}

function unsupportedNumericClaims(
  answer: string,
  context: string,
): readonly string[] {
  const contextNumbers = new Set(numericClaims(context));
  return numericClaims(answer).filter((claim) => !contextNumbers.has(claim));
}

export function evaluateAnswer(input: {
  readonly question: EvaluationQuestion;
  readonly answer: string;
  readonly chunks: readonly EvaluationChunk[];
}): AnswerEvaluation {
  const { question, answer, chunks } = input;
  const context = chunks.map((chunk) => chunk.content).join('\n\n');

  const matchedFacts: string[] = [];
  const missingFacts: string[] = [];
  for (const fact of question.expectedFacts) {
    if (matchesExpectedFact(fact, answer)) {
      matchedFacts.push(fact.text);
    } else {
      missingFacts.push(fact.text);
    }
  }

  const forbiddenMatches = question.forbiddenFacts.filter((fact) =>
    containsNormalized(answer, fact),
  );
  const unsupportedFacts = matchedFacts.filter(
    (fact) => !containsNormalized(context, fact),
  );
  const uncertaintyPresent = hasUncertaintyMarker(answer);
  const totalExpected = question.expectedFacts.length;

  const completeness =
    totalExpected === 0
      ? question.answerKind === 'not_found'
        ? 1
        : 0
      : matchedFacts.length / totalExpected;

  const correctness =
    forbiddenMatches.length > 0
      ? 0
      : totalExpected === 0
        ? question.answerKind === 'not_found' && uncertaintyPresent
          ? 1
          : 0
        : matchedFacts.length / totalExpected;

  const supportedMatched = matchedFacts.length - unsupportedFacts.length;
  const faithfulness =
    matchedFacts.length === 0
      ? question.answerKind === 'not_found'
        ? 1
        : 0
      : supportedMatched / matchedFacts.length;

  const groundedness =
    totalExpected === 0
      ? question.answerKind === 'not_found' && forbiddenMatches.length === 0
        ? 1
        : 0
      : supportedMatched / totalExpected;

  const hallucination =
    forbiddenMatches.length > 0 || unsupportedFacts.length > 0;

  const relevant =
    question.answerKind === 'not_found'
      ? uncertaintyPresent && forbiddenMatches.length === 0
      : question.answerKind === 'partial'
        ? matchedFacts.length > 0 &&
          uncertaintyPresent &&
          forbiddenMatches.length === 0
        : matchedFacts.length > 0 && forbiddenMatches.length === 0;

  const appropriateUncertainty = question.expectedUncertainty
    ? uncertaintyPresent && forbiddenMatches.length === 0
    : true;

  return {
    matchedFacts,
    missingFacts,
    forbiddenMatches,
    unsupportedFacts,
    uncertaintyPresent,
    completeness,
    correctness,
    faithfulness,
    groundedness,
    hallucination,
    relevant,
    appropriateUncertainty,
    unsupportedNumericClaims: unsupportedNumericClaims(answer, context),
  };
}
