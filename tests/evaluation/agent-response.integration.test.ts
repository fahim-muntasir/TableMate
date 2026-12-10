import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { createWaiterRunner } from '../../src/agent/runner.js';
import { createKnowledgeTools } from '../../src/agent/tools/index.js';
import type { RetrievedKnowledgeChunk } from '../../src/domain/retrieval.js';
import type { KnowledgeRetrievalService } from '../../src/services/knowledge-retrieval.service.js';
import { evaluateAgentAnswers } from '../../evaluation/agent-evaluator.js';
import {
  createEvaluationSessionStore,
  createRecordingRetrievalService,
  recordedEvaluationChunks,
} from '../../evaluation/adapters.js';
import { makeChunk, makeQuestion } from './fixtures.js';

type MockResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;

function response(text: string): MockResult {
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

function toolCall(toolName: string, input: string): MockResult {
  return {
    content: [
      { type: 'tool-call', toolCallId: 'call_1', toolName, input },
    ],
    finishReason: { unified: 'tool-calls', raw: 'tool_calls' },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 2, text: 0, reasoning: 0 },
    },
    warnings: [],
  };
}

function retrievedChunk(): RetrievedKnowledgeChunk {
  const chunk = makeChunk();
  return {
    chunkId: chunk.chunkId,
    content: chunk.content,
    similarity: chunk.similarity,
    restaurantId: chunk.restaurantId,
    documentId: 'doc_a',
    documentKey: chunk.documentKey,
    documentTitle: chunk.documentTitle,
    categoryId: 'category_a',
    categoryKey: chunk.categoryKey,
    categoryName: 'Policies',
    source: null,
    chunkIndex: chunk.chunkIndex,
    version: 1,
    metadata: null,
  };
}

function retrievalStub(
  chunks: readonly RetrievedKnowledgeChunk[],
): KnowledgeRetrievalService {
  return { search: async () => chunks };
}

/**
 * Runs the real waiter runner and knowledge tool with a mock model, then scores
 * the answer deterministically. No live provider or database is used.
 */
async function runEvaluationQuestion(
  model: MockLanguageModelV4,
  question: ReturnType<typeof makeQuestion>,
  chunks: readonly RetrievedKnowledgeChunk[],
) {
  const sessionStore = createEvaluationSessionStore({ createId: () => 'eval' });
  const recording = createRecordingRetrievalService(
    retrievalStub(chunks),
    () => 0,
  );
  const tools = createKnowledgeTools({
    retrievalService: recording,
    restaurantId: question.restaurantId,
  });
  const runner = createWaiterRunner({ tools, model, sessionStore });
  const session = await sessionStore.createSession();
  const result = await runner.runTurn(question.question, session.sessionId);

  return {
    answer: result.text,
    retrievedChunks: recordedEvaluationChunks(recording.calls),
    retrievalCalled: recording.calls.length > 0,
    ...(result.ok
      ? {}
      : { answerError: { code: result.code, retryable: false } }),
  };
}

describe('automated agent answer evaluation', () => {
  it('scores a grounded tool-using answer as complete and faithful', async () => {
    const question = makeQuestion();
    const model = new MockLanguageModelV4({
      doGenerate: [
        toolCall(
          'search_restaurant_knowledge',
          JSON.stringify({ query: 'policy' }),
        ),
        response('The policy is documented.'),
      ],
    });

    const result = await evaluateAgentAnswers({
      questions: [question],
      runQuestion: () =>
        runEvaluationQuestion(model, question, [retrievedChunk()]),
      now: () => 0,
    });

    expect(result.failures).toEqual([]);
    expect(result.results[0]?.retrievalCalled).toBe(true);
    expect(result.results[0]?.retrievedChunks).toBe(1);
    expect(result.results[0]?.evaluation.completeness).toBe(1);
    expect(result.results[0]?.evaluation.correctness).toBe(1);
    expect(result.results[0]?.evaluation.faithfulness).toBe(1);
    expect(result.results[0]?.evaluation.groundedness).toBe(1);
    expect(result.results[0]?.evaluation.hallucination).toBe(false);
    expect(result.summary.retrievalCalledRate).toBe(1);
  });

  it('scores an uncertain answer for missing information as appropriate', async () => {
    const question = makeQuestion({
      id: 'missing',
      scenario: 'unanswerable',
      topics: ['missing_information'],
      question: 'Do you have a play area?',
      expectedDocumentKeys: [],
      expectedFacts: [],
      forbiddenFacts: ['we have a play area'],
      answerKind: 'not_found',
      expectedUncertainty: true,
    });
    const model = new MockLanguageModelV4({
      doGenerate: [
        toolCall(
          'search_restaurant_knowledge',
          JSON.stringify({ query: 'play area' }),
        ),
        response(
          "I don't have that information. Please ask the restaurant staff.",
        ),
      ],
    });

    const result = await evaluateAgentAnswers({
      questions: [question],
      runQuestion: () => runEvaluationQuestion(model, question, []),
      now: () => 0,
    });

    expect(result.results[0]?.evaluation.uncertaintyPresent).toBe(true);
    expect(result.results[0]?.evaluation.appropriateUncertainty).toBe(true);
    expect(result.results[0]?.evaluation.relevant).toBe(true);
    expect(result.results[0]?.evaluation.hallucination).toBe(false);
  });

  it('flags an invented answer even when retrieval was called', async () => {
    const question = makeQuestion({
      id: 'invented',
      scenario: 'unanswerable',
      topics: ['missing_information'],
      question: 'Do you have a play area?',
      expectedDocumentKeys: [],
      expectedFacts: [],
      forbiddenFacts: ['we have a play area'],
      answerKind: 'not_found',
      expectedUncertainty: true,
    });
    const model = new MockLanguageModelV4({
      doGenerate: [
        toolCall(
          'search_restaurant_knowledge',
          JSON.stringify({ query: 'play area' }),
        ),
        response('Yes, we have a play area for children.'),
      ],
    });

    const result = await evaluateAgentAnswers({
      questions: [question],
      runQuestion: () => runEvaluationQuestion(model, question, []),
      now: () => 0,
    });

    expect(result.results[0]?.evaluation.hallucination).toBe(true);
    expect(result.results[0]?.evaluation.appropriateUncertainty).toBe(false);
    expect(result.results[0]?.evaluation.relevant).toBe(false);
    expect(result.summary.hallucinationRate).toBe(1);
  });
});
