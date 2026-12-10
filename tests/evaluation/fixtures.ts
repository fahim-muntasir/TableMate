import type {
  EvaluationChunk,
  EvaluationQuestion,
} from '../../evaluation/domain.js';

const BASE_QUESTION: EvaluationQuestion = {
  id: 'test_question',
  restaurantId: 'tablemate_bistro',
  scenario: 'answerable',
  topics: ['policies'],
  question: 'What is the policy?',
  expectedDocumentKeys: ['doc_a'],
  expectedFacts: [{ text: 'The policy is documented.' }],
  forbiddenFacts: ['The policy does not exist.'],
  answerKind: 'direct',
  expectedUncertainty: false,
};

export function makeQuestion(
  overrides: Partial<EvaluationQuestion> = {},
): EvaluationQuestion {
  return { ...BASE_QUESTION, ...overrides };
}

const BASE_CHUNK: EvaluationChunk = {
  chunkId: 'chunk_a_0',
  documentKey: 'doc_a',
  chunkIndex: 0,
  restaurantId: 'tablemate_bistro',
  similarity: 0.9,
  content: 'The policy is documented.',
  documentTitle: 'Policy',
  categoryKey: 'policies',
};

export function makeChunk(
  overrides: Partial<EvaluationChunk> = {},
): EvaluationChunk {
  return { ...BASE_CHUNK, ...overrides };
}
