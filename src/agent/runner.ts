import { randomUUID } from 'node:crypto';
import {
  MaxTurnsExceededError,
  MemorySession,
  ModelBehaviorError,
  ModelRefusalError,
  ModelTimeoutError,
  Runner,
  ToolCallError,
  ToolTimeoutError,
  UserError,
  type Agent,
  type Model,
  type Session,
  type Tool,
} from '@openai/agents';
import type { Logger } from '../logging/logger.js';
import { createWaiterAgent } from './waiter-agent.js';

export const DEFAULT_MAX_TURNS = 12;
export const MAX_INPUT_LENGTH = 2_000;
const WORKFLOW_NAME = 'TableMate Restaurant Waiter';

export type WaiterRunnerErrorCode =
  | 'INVALID_INPUT'
  | 'MAX_TURNS'
  | 'MODEL_BEHAVIOR'
  | 'MODEL_REFUSAL'
  | 'MODEL_TIMEOUT'
  | 'TOOL_TIMEOUT'
  | 'TOOL_CALL'
  | 'USER_ERROR'
  | 'INTERRUPTED'
  | 'INTERNAL_ERROR';

export interface RunnerErrorMapping {
  readonly code: WaiterRunnerErrorCode;
  readonly message: string;
}

export type WaiterTurnResult =
  | {
      readonly ok: true;
      readonly text: string;
      readonly turnId: string;
    }
  | {
      readonly ok: false;
      readonly code: WaiterRunnerErrorCode;
      readonly text: string;
      readonly turnId: string;
    };

export interface WaiterRunnerOptions {
  readonly tools: readonly Tool<unknown>[];
  /** A configured model name or model instance. Omit to use the SDK default. */
  readonly model?: string | Model | undefined;
  readonly logger?: Logger | undefined;
  readonly tracingEnabled?: boolean | undefined;
  readonly maxTurns?: number | undefined;
  readonly session?: Session | undefined;
  /** Injectable for deterministic turn IDs in tests. */
  readonly createTurnId?: (() => string) | undefined;
}

const SAFE_RUNNER_MESSAGES = {
  MAX_TURNS:
    "I wasn't able to finish that. Could you say it in a simpler way?",
  MODEL_BEHAVIOR: 'I had trouble understanding that. Could you rephrase?',
  MODEL_REFUSAL: "I can't help with that request.",
  MODEL_TIMEOUT: 'The response took too long. Please try again.',
  TOOL_TIMEOUT: 'That check took too long. Please try again.',
  TOOL_CALL: "I couldn't complete that step. Please try again.",
  USER_ERROR: 'Something went wrong on my side. Please try again.',
  INTERRUPTED: "I couldn't finish that request. Please try again.",
  INTERNAL_ERROR: 'Something went wrong on my side. Please try again.',
} as const;

/**
 * Maps documented SDK failures to stable codes and customer-safe messages.
 * Raw error messages and stack traces never leave this function.
 */
export function mapRunnerError(error: unknown): RunnerErrorMapping {
  if (error instanceof MaxTurnsExceededError) {
    return {
      code: 'MAX_TURNS',
      message: SAFE_RUNNER_MESSAGES.MAX_TURNS,
    };
  }

  if (error instanceof ModelBehaviorError) {
    return {
      code: 'MODEL_BEHAVIOR',
      message: SAFE_RUNNER_MESSAGES.MODEL_BEHAVIOR,
    };
  }

  if (error instanceof ModelRefusalError) {
    return {
      code: 'MODEL_REFUSAL',
      message: SAFE_RUNNER_MESSAGES.MODEL_REFUSAL,
    };
  }

  if (error instanceof ModelTimeoutError) {
    return {
      code: 'MODEL_TIMEOUT',
      message: SAFE_RUNNER_MESSAGES.MODEL_TIMEOUT,
    };
  }

  if (error instanceof ToolTimeoutError) {
    return {
      code: 'TOOL_TIMEOUT',
      message: SAFE_RUNNER_MESSAGES.TOOL_TIMEOUT,
    };
  }

  if (error instanceof ToolCallError) {
    return {
      code: 'TOOL_CALL',
      message: SAFE_RUNNER_MESSAGES.TOOL_CALL,
    };
  }

  if (error instanceof UserError) {
    return {
      code: 'USER_ERROR',
      message: SAFE_RUNNER_MESSAGES.USER_ERROR,
    };
  }

  return {
    code: 'INTERNAL_ERROR',
    message: SAFE_RUNNER_MESSAGES.INTERNAL_ERROR,
  };
}

/**
 * Runs one customer turn through the SDK and returns text or a safe failure.
 * The CLI never sees a raw SDK exception.
 */
export class WaiterRunner {
  readonly agent: Agent<unknown>;
  readonly #runner: Runner;
  readonly #session: Session;
  readonly #logger: Logger | undefined;
  readonly #maxTurns: number;
  readonly #createTurnId: () => string;

  constructor({
    tools,
    model,
    logger,
    tracingEnabled = false,
    maxTurns = DEFAULT_MAX_TURNS,
    session,
    createTurnId,
  }: WaiterRunnerOptions) {
    this.agent = createWaiterAgent({ tools, model });
    this.#logger = logger;
    this.#maxTurns = maxTurns;
    this.#createTurnId = createTurnId ?? (() => `turn_${randomUUID()}`);
    this.#session = session ?? new MemorySession();
    this.#runner = new Runner({
      tracingDisabled: !tracingEnabled,
      traceIncludeSensitiveData: false,
      workflowName: WORKFLOW_NAME,
      toolExecution: { maxFunctionToolConcurrency: 1 },
      toolNotFoundBehavior: 'raise_error',
    });
  }

  async runTurn(input: string): Promise<WaiterTurnResult> {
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
      logger?.warn('turn.rejected', {
        reason: 'input_too_long',
        inputLength: input.length,
      });
      return {
        ok: false,
        code: 'INVALID_INPUT',
        text: 'That message is too long. Please shorten it and try again.',
        turnId,
      };
    }

    logger?.info('turn.start', { inputLength: input.length });

    try {
      const result = await this.#runner.run(this.agent, input, {
        maxTurns: this.#maxTurns,
        session: this.#session,
      });

      if (result.interruptions.length > 0) {
        logger?.warn('turn.interrupted', {
          interruptionCount: result.interruptions.length,
        });

        return {
          ok: false,
          code: 'INTERRUPTED',
          text: SAFE_RUNNER_MESSAGES.INTERRUPTED,
          turnId,
        };
      }

      const finalText = result.finalOutput;

      if (typeof finalText !== 'string' || finalText.trim().length === 0) {
        logger?.error('turn.empty_response', {});
        return {
          ok: false,
          code: 'INTERNAL_ERROR',
          text: SAFE_RUNNER_MESSAGES.INTERNAL_ERROR,
          turnId,
        };
      }

      logger?.info('turn.end', {
        outcome: 'ok',
        responseLength: finalText.length,
      });

      return { ok: true, text: finalText, turnId };
    } catch (error) {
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

export function createWaiterRunner(
  options: WaiterRunnerOptions,
): WaiterRunner {
  return new WaiterRunner(options);
}
