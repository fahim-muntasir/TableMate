import { randomUUID } from 'node:crypto';
import { modelMessageSchema, type ModelMessage } from 'ai';
import type { RetrievedKnowledgeChunk } from '../src/domain/retrieval.js';
import type { KnowledgeRetrievalService } from '../src/services/knowledge-retrieval.service.js';
import {
  SessionNotFoundError,
  type ConversationSession,
  type ConversationSessionStore,
} from '../src/session/conversation-session-store.js';
import type { EvaluationChunk } from './domain.js';
import { safeError } from './metrics.js';

export function toEvaluationChunk(chunk: RetrievedKnowledgeChunk): EvaluationChunk {
  return {
    chunkId: chunk.chunkId,
    documentKey: chunk.documentKey,
    chunkIndex: chunk.chunkIndex,
    restaurantId: chunk.restaurantId,
    similarity: chunk.similarity,
    content: chunk.content,
    documentTitle: chunk.documentTitle,
    categoryKey: chunk.categoryKey,
  };
}

export interface RetrievalCallRecord {
  readonly restaurantId: string;
  readonly query: string;
  readonly chunks: readonly RetrievedKnowledgeChunk[];
  readonly errorCode?: string;
  readonly latencyMs: number;
}

export interface RecordingRetrievalService extends KnowledgeRetrievalService {
  readonly calls: RetrievalCallRecord[];
}

/**
 * Records the arguments and results of an evaluation-only retrieval call. It is
 * used to observe tool selection without changing the production tool contract.
 */
export function createRecordingRetrievalService(
  service: KnowledgeRetrievalService,
  now: () => number = Date.now,
): RecordingRetrievalService {
  const calls: RetrievalCallRecord[] = [];

  return {
    calls,
    async search(restaurantId, query, options) {
      const startedAt = now();
      try {
        const chunks = await service.search(restaurantId, query, options);
        calls.push({
          restaurantId,
          query,
          chunks,
          latencyMs: Math.max(0, now() - startedAt),
        });
        return chunks;
      } catch (error) {
        calls.push({
          restaurantId,
          query,
          chunks: [],
          errorCode: safeError(error).code,
          latencyMs: Math.max(0, now() - startedAt),
        });
        throw error;
      }
    },
  };
}

export function recordedEvaluationChunks(
  calls: readonly RetrievalCallRecord[],
): readonly EvaluationChunk[] {
  const byId = new Map<string, EvaluationChunk>();

  for (const call of calls) {
    for (const chunk of call.chunks) {
      byId.set(chunk.chunkId, toEvaluationChunk(chunk));
    }
  }

  return [...byId.values()];
}

export interface EvaluationSessionStoreOptions {
  readonly createId?: (() => string) | undefined;
}

/**
 * In-memory session store for evaluation runs. It never writes conversations to
 * the application database and never shares state between questions.
 */
export function createEvaluationSessionStore({
  createId = randomUUID,
}: EvaluationSessionStoreOptions = {}): ConversationSessionStore {
  const sessions = new Map<string, ModelMessage[]>();

  function assertSession(sessionId: string): ModelMessage[] {
    const messages = sessions.get(sessionId);
    if (messages === undefined) {
      throw new SessionNotFoundError();
    }
    return messages;
  }

  return {
    async createSession() {
      const sessionId = `session_${createId()}`;
      sessions.set(sessionId, []);
      const session: ConversationSession = { sessionId, messages: [] };
      return session;
    },

    async getSession(sessionId) {
      return { sessionId, messages: [...assertSession(sessionId)] };
    },

    async appendMessages(sessionId, messages) {
      const validated = modelMessageSchema.array().parse(messages);
      const stored = assertSession(sessionId);
      stored.push(...validated);
    },

    async updateSession(sessionId, messages) {
      const validated = modelMessageSchema.array().parse(messages);
      assertSession(sessionId);
      sessions.set(sessionId, [...validated]);
      return { sessionId, messages: [...validated] };
    },

    async clearSession(sessionId) {
      return sessions.delete(sessionId);
    },
  };
}
