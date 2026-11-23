import { randomUUID } from 'node:crypto';
import type {
  LanguageModel,
  ModelMessage,
  ToolLoopAgent,
  ToolSet,
} from 'ai';
import type { Logger } from '../logging/logger.js';
import {
  InvalidSessionIdError,
  SessionNotFoundError,
  type ConversationSession,
  type ConversationSessionStore,
} from '../session/conversation-session-store.js';
import { createWaiterAgent } from './waiter-agent.js';

export const DEFAULT_MAX_TURNS = 12;
export const MAX_INPUT_LENGTH = 2_000;

export type WaiterRunnerErrorCode =
  | 'INVALID_INPUT'
  | 'MAX_TURNS'
  | 'MODEL_ERROR'
  | 'INTERNAL_ERROR'
  | 'INVALID_SESSION'
  | 'SESSION_NOT_FOUND';

export interface RunnerErrorMapping {
  readonly code: WaiterRunnerErrorCode;
  readonly message: string;
}

export type WaiterTurnResult =
  | { readonly ok: true; readonly text: string; readonly turnId: string }
  | {
      readonly ok: false;
      readonly code: WaiterRunnerErrorCode;
      readonly text: string;
      readonly turnId: string;
    };

export interface WaiterRunnerOptions {
  readonly tools: ToolSet;
  readonly model: LanguageModel;
  readonly sessionStore: ConversationSessionStore;
  readonly logger?: Logger | undefined;
  readonly maxTurns?: number | undefined;
  readonly createTurnId?: (() => string) | undefined;
}

const SAFE_RUNNER_MESSAGES = {
  MAX_TURNS: "I wasn't able to finish that. Could you say it in a simpler way?",
  MODEL_ERROR: 'I could not reach the menu assistant just now. Please try again.',
  INTERNAL_ERROR: 'Something went wrong on my side. Please try again.',
} as const;

export function mapRunnerError(_error: unknown): RunnerErrorMapping {
  return { code: 'MODEL_ERROR', message: SAFE_RUNNER_MESSAGES.MODEL_ERROR };
}

/** Runs one turn through the AI SDK agent and keeps its conversation in process. */
export class WaiterRunner {
  readonly agent: ToolLoopAgent<{ sessionId: string }, ToolSet>;
  readonly #logger: Logger | undefined;
  readonly #sessionStore: ConversationSessionStore;
  readonly #maxTurns: number;
  readonly #createTurnId: () => string;
  readonly #history: ModelMessage[] = [];

  constructor({
    tools,
    model,
    sessionStore,
    logger,
    maxTurns = DEFAULT_MAX_TURNS,
    createTurnId,
  }: WaiterRunnerOptions) {
    this.agent = createWaiterAgent({ tools, model, maxSteps: maxTurns });
    this.#logger = logger;
    this.#sessionStore = sessionStore;
    this.#maxTurns = maxTurns;
    this.#createTurnId = createTurnId ?? (() => `turn_${randomUUID()}`);
  }

  async runTurn(
    input: string,
    sessionId?: string,
  ): Promise<WaiterTurnResult> {
    const turnId = this.#createTurnId();
    const logger = this.#logger?.child({ turnId });
    const text = input.trim();

    if (text.length === 0) {
      logger?.warn('turn.rejected', { reason: 'empty_input' });
      return {
        ok: false,
        code: 'INVALID_INPUT',
        text: 'Please enter a message.',
        turnId,
      };
    }
    if (input.length > MAX_INPUT_LENGTH) {
      logger?.warn('turn.rejected', { reason: 'input_too_long', inputLength: input.length });
      return {
        ok: false,
        code: 'INVALID_INPUT',
        text: 'That message is too long. Please shorten it and try again.',
        turnId,
      };
    }

    if (typeof sessionId !== 'string' || sessionId.trim().length === 0) {
      logger?.warn('turn.rejected', { reason: 'missing_session_id' });
      return {
        ok: false,
        code: 'INVALID_SESSION',
        text: 'This conversation session is invalid. Please start a new conversation.',
        turnId,
      };
    }

    let session: ConversationSession;
    try {
      session = this.#sessionStore.getSession(sessionId);
    } catch (error) {
      if (error instanceof InvalidSessionIdError) {
        logger?.warn('turn.rejected', { reason: 'invalid_session_id' });
        return {
          ok: false,
          code: 'INVALID_SESSION',
          text: 'This conversation session is invalid. Please start a new conversation.',
          turnId,
        };
      }
      if (error instanceof SessionNotFoundError) {
        logger?.warn('turn.rejected', { reason: 'session_not_found' });
        return {
          ok: false,
          code: 'SESSION_NOT_FOUND',
          text: 'This conversation has ended. Please start a new conversation.',
          turnId,
        };
      }
      throw error;
    }

    logger?.info('turn.start', { inputLength: input.length });
    try {
      const result = await this.agent.generate({
        messages: [...session.messages, { role: 'user', content: input }],
        options: { sessionId },
      });

      if (
        result.finishReason === 'tool-calls' &&
        result.steps.length >= this.#maxTurns
      ) {
        logger?.warn('turn.max_steps', { maxSteps: this.#maxTurns });
        return {
          ok: false,
          code: 'MAX_TURNS',
          text: SAFE_RUNNER_MESSAGES.MAX_TURNS,
          turnId,
        };
      }
      if (result.text.trim().length === 0) {
        logger?.error('turn.empty_response', {});
        return {
          ok: false,
          code: 'INTERNAL_ERROR',
          text: SAFE_RUNNER_MESSAGES.INTERNAL_ERROR,
          turnId,
        };
      }

      this.#sessionStore.updateSession(sessionId, [
        ...session.messages,
        { role: 'user', content: input },
        ...result.responseMessages,
      ]);
      logger?.info('turn.end', { outcome: 'ok', responseLength: result.text.length });
      return { ok: true, text: result.text, turnId };
    } catch (error) {
      if (error instanceof InvalidSessionIdError) {
        return {
          ok: false,
          code: 'INVALID_SESSION',
          text: 'This conversation session is invalid. Please start a new conversation.',
          turnId,
        };
      }
      if (error instanceof SessionNotFoundError) {
        return {
          ok: false,
          code: 'SESSION_NOT_FOUND',
          text: 'This conversation has ended. Please start a new conversation.',
          turnId,
        };
      }
      const mapping = mapRunnerError(error);
      logger?.error('turn.error', {
        errorName: error instanceof Error ? error.name : typeof error,
        code: mapping.code,
      });
      return {
        ok: false,
        code: mapping.code,
        text: mapping.message,
        turnId,
      };
    }
  }
}

export function createWaiterRunner(options: WaiterRunnerOptions): WaiterRunner {
  return new WaiterRunner(options);
}
