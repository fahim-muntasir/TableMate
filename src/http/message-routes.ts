import {
  messageHistoryDataSchema,
  messageReplyDataSchema,
  sendMessageBodySchema,
  type PresentationBlock,
} from '@tablemate/contracts';
import type { FastifyInstance } from 'fastify';
import { DomainError } from '../domain/errors.js';
import type { ConversationHistoryService } from '../services/conversation-history.service.js';
import {
  createChatQueue,
  type ChatQueueLimits,
} from './chat-queue.js';
import { envelope } from './envelope.js';
import {
  HttpProblem,
  rateLimitedError,
  serverBusyError,
  unauthorizedError,
} from './errors.js';
import type { GuestCookieCodec } from './guest-cookie.js';
import type { WebGuestSessionService } from './session-routes.js';
import { createTurnSerializer } from './turn-serializer.js';

/** Minimal structural runner contract so HTTP never imports the agent module. */
export type TurnResult =
  | {
      readonly ok: true;
      readonly text: string;
      readonly blocks?: readonly PresentationBlock[] | undefined;
    }
  | { readonly ok: false; readonly code: string; readonly text: string };

export interface TurnRunner {
  runTurn(input: string, sessionId?: string): Promise<TurnResult>;
}

export interface MessageRouteDependencies {
  readonly webGuestSessions: WebGuestSessionService;
  readonly guestCookie: GuestCookieCodec;
  readonly runner: TurnRunner;
  readonly conversationHistory: ConversationHistoryService;
  /** Test-only overrides for the in-process turn admission limits. */
  readonly turnAdmission?: {
    readonly limits?: Partial<ChatQueueLimits>;
    readonly now?: () => number;
  };
}

const SAFE_INTERNAL_TEXT = 'Something went wrong. Please try again.';

/** A session already has a running turn plus one waiting turn. */
const SESSION_QUEUE_RETRY_AFTER_SECONDS = 5;

/** Global execution slots or the queue wait deadline are exhausted. */
const BUSY_RETRY_AFTER_SECONDS = 2;

/**
 * Maps a runner-handled failure onto the shared HTTP error envelope. The runner
 * already produced customer-safe text; unknown codes fall back to a fixed
 * internal message instead of echoing model or provider details.
 */
function runnerFailure(result: Extract<TurnResult, { ok: false }>): HttpProblem {
  const message = result.text.trim().length > 0 ? result.text : SAFE_INTERNAL_TEXT;

  switch (result.code) {
    case 'INVALID_INPUT':
      return new HttpProblem(400, {
        code: 'VALIDATION_ERROR',
        message,
        retryable: false,
      });
    case 'INVALID_SESSION':
    case 'SESSION_NOT_FOUND':
      return new HttpProblem(401, {
        code: 'SESSION_NOT_FOUND',
        message,
        retryable: false,
      });
    case 'MAX_TURNS':
      return new HttpProblem(503, {
        code: 'MAX_TURNS',
        message,
        retryable: true,
      });
    case 'MODEL_ERROR':
      return new HttpProblem(503, {
        code: 'MODEL_ERROR',
        message,
        retryable: true,
      });
    case 'INTERNAL_ERROR':
      return new HttpProblem(500, {
        code: 'INTERNAL_ERROR',
        message,
        retryable: true,
      });
    default:
      return new HttpProblem(500, {
        code: 'INTERNAL_ERROR',
        message: SAFE_INTERNAL_TEXT,
        retryable: true,
      });
  }
}

/**
 * Guest conversation routes. Identity comes only from the signed cookie, and
 * turns go through the shared runner so cart, order, approval, and RAG logic
 * are never duplicated here.
 */
export function registerMessageRoutes(
  app: FastifyInstance,
  deps: MessageRouteDependencies,
): void {
  const serializer = createTurnSerializer();
  const chatQueue = createChatQueue({
    serialize: serializer.serialize,
    ...(deps.turnAdmission ?? {}),
  });

  app.post('/api/v1/messages', async (request, reply) => {
    const guestId = deps.guestCookie.read(request.headers.cookie);
    if (guestId === null) {
      throw unauthorizedError();
    }

    const body = sendMessageBodySchema.safeParse(request.body);
    if (!body.success) {
      throw new DomainError('VALIDATION_ERROR');
    }

    // A fully read request stream is auto-destroyed by Node even while the
    // client is still waiting, so `request.raw.destroyed` cannot detect a
    // disconnect. The response only closes early when the client really goes
    // away; track that explicitly before any await or queued work.
    let clientDisconnected = false;
    reply.raw.once('close', () => {
      if (!reply.raw.writableEnded) {
        clientDisconnected = true;
      }
    });

    const sessionId =
      await deps.webGuestSessions.getSessionIdForWebGuest(guestId);
    const outcome = await chatQueue.run(
      sessionId,
      () => deps.runner.runTurn(body.data.message, sessionId),
      {
        isAborted: () =>
          clientDisconnected || reply.raw.writableEnded === true,
      },
    );

    if (outcome.status === 'aborted') {
      // The client is gone, so no model call was made and no body is needed.
      return reply.code(204).send();
    }
    if (outcome.status === 'queue_full_session') {
      throw rateLimitedError(SESSION_QUEUE_RETRY_AFTER_SECONDS);
    }
    if (outcome.status === 'queue_full_global' || outcome.status === 'queue_timeout') {
      throw serverBusyError(BUSY_RETRY_AFTER_SECONDS);
    }

    const result = outcome.value;

    if (!result.ok) {
      throw runnerFailure(result);
    }

    return envelope(
      messageReplyDataSchema.parse({
        message: {
          role: 'assistant',
          text: result.text,
          ...(result.blocks === undefined ? {} : { blocks: result.blocks }),
        },
      }),
    );
  });

  app.get('/api/v1/messages', async (request) => {
    const guestId = deps.guestCookie.read(request.headers.cookie);
    if (guestId === null) {
      throw unauthorizedError();
    }

    const sessionId =
      await deps.webGuestSessions.findSessionIdForWebGuest(guestId);
    if (sessionId === null) {
      return envelope(messageHistoryDataSchema.parse({ messages: [] }));
    }

    const messages = await deps.conversationHistory.getHistory(sessionId);

    return envelope(
      messageHistoryDataSchema.parse({ messages: messages ?? [] }),
    );
  });
}
