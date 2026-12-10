import { describe, expect, it, vi } from 'vitest';
import type { KnowledgeRetrievalService } from '../../src/services/knowledge-retrieval.service.js';
import type { RetrievedKnowledgeChunk } from '../../src/domain/retrieval.js';
import { SessionNotFoundError } from '../../src/session/conversation-session-store.js';
import {
  createEvaluationSessionStore,
  createRecordingRetrievalService,
  recordedEvaluationChunks,
  toEvaluationChunk,
} from '../../evaluation/adapters.js';

function retrievedChunk(overrides: Partial<RetrievedKnowledgeChunk> = {}): RetrievedKnowledgeChunk {
  return {
    chunkId: 'chunk_a_0',
    content: 'The policy is documented.',
    similarity: 0.9,
    restaurantId: 'tablemate_bistro',
    documentId: 'doc_a',
    documentKey: 'doc_a',
    documentTitle: 'Policy',
    categoryId: 'category_a',
    categoryKey: 'policies',
    categoryName: 'Policies',
    source: null,
    chunkIndex: 0,
    version: 1,
    metadata: null,
    ...overrides,
  };
}

describe('evaluation adapters', () => {
  it('maps a retrieved chunk while dropping production-only identifiers', () => {
    const mapped = toEvaluationChunk(retrievedChunk());

    expect(mapped).toEqual({
      chunkId: 'chunk_a_0',
      documentKey: 'doc_a',
      chunkIndex: 0,
      restaurantId: 'tablemate_bistro',
      similarity: 0.9,
      content: 'The policy is documented.',
      documentTitle: 'Policy',
      categoryKey: 'policies',
    });
  });

  it('records retrieval calls, results, and latency', async () => {
    const service: KnowledgeRetrievalService = {
      search: vi.fn(async () => [retrievedChunk()]),
    };
    let clock = 0;
    const recording = createRecordingRetrievalService(service, () => {
      clock += 4;
      return clock;
    });

    await recording.search('tablemate_bistro', 'policy', { topK: 5 });

    expect(recording.calls).toHaveLength(1);
    expect(recording.calls[0]?.restaurantId).toBe('tablemate_bistro');
    expect(recording.calls[0]?.query).toBe('policy');
    expect(recording.calls[0]?.latencyMs).toBe(4);
    expect(recordedEvaluationChunks(recording.calls)).toHaveLength(1);
  });

  it('records a failed retrieval call with a safe code and rethrows', async () => {
    const service: KnowledgeRetrievalService = {
      search: vi.fn(async () => {
        throw Object.assign(new Error('provider secret'), {
          code: 'RETRIEVAL_EMBEDDING_FAILED',
          retryable: true,
        });
      }),
    };
    const recording = createRecordingRetrievalService(service, () => 0);

    await expect(
      recording.search('tablemate_bistro', 'policy'),
    ).rejects.toThrow('provider secret');
    expect(recording.calls[0]?.errorCode).toBe('RETRIEVAL_EMBEDDING_FAILED');
    expect(recording.calls[0]?.chunks).toEqual([]);
    expect(JSON.stringify(recording.calls)).not.toContain('provider secret');
  });

  it('deduplicates chunks returned by multiple calls', async () => {
    const recording = createRecordingRetrievalService(
      {
        search: async () => [
          retrievedChunk(),
          retrievedChunk({ chunkId: 'chunk_b_0', documentKey: 'doc_b' }),
        ],
      },
      () => 0,
    );

    await recording.search('tablemate_bistro', 'first');
    await recording.search('tablemate_bistro', 'second');

    expect(recordedEvaluationChunks(recording.calls)).toHaveLength(2);
  });

  it('manages isolated in-memory sessions', async () => {
    const store = createEvaluationSessionStore({ createId: () => 'fixed' });
    const session = await store.createSession();

    expect(session.sessionId).toBe('session_fixed');
    expect((await store.getSession(session.sessionId)).messages).toEqual([]);

    await store.appendMessages(session.sessionId, [
      { role: 'user', content: 'Hello' },
    ]);
    expect((await store.getSession(session.sessionId)).messages).toHaveLength(1);
    expect((await store.getSession(session.sessionId)).messages[0]).toEqual({
      role: 'user',
      content: 'Hello',
    });

    await store.updateSession(session.sessionId, [
      { role: 'assistant', content: 'Hi' },
    ]);
    expect((await store.getSession(session.sessionId)).messages).toEqual([
      { role: 'assistant', content: 'Hi' },
    ]);

    expect(await store.clearSession(session.sessionId)).toBe(true);
    await expect(store.getSession(session.sessionId)).rejects.toBeInstanceOf(
      SessionNotFoundError,
    );
  });

  it('rejects invalid messages before storing them', async () => {
    const store = createEvaluationSessionStore({ createId: () => 'fixed' });
    const session = await store.createSession();

    await expect(
      store.appendMessages(session.sessionId, [
        { role: 'narrator', content: 'unexpected' } as never,
      ]),
    ).rejects.toThrow();
    expect((await store.getSession(session.sessionId)).messages).toEqual([]);
  });
});
