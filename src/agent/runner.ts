import { randomUUID } from 'node:crypto';
import type {
  LanguageModel,
  ToolLoopAgent,
  ToolSet,
} from 'ai';
import { DatabaseError } from '../db/errors.js';
import type { Logger } from '../logging/logger.js';
import type { PresentationBlock } from '../domain/presentation.js';
import type { Order } from '../domain/types.js';
import type { OrderApprovalWorkflow } from '../services/order-approval-workflow.js';
import type { PresentationService } from '../services/presentation.service.js';
import {
  InvalidSessionIdError,
  SessionNotFoundError,
  type ConversationSession,
  type ConversationSessionStore,
} from '../session/conversation-session-store.js';
import { collectPresentationToolTrace } from './presentation-trace.js';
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
  | {
      readonly ok: true;
      readonly text: string;
      readonly turnId: string;
      readonly blocks?: readonly PresentationBlock[];
    }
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
  readonly approvalWorkflow?: OrderApprovalWorkflow | undefined;
  readonly presentationService?: PresentationService | undefined;
}

const SAFE_RUNNER_MESSAGES = {
  MAX_TURNS: "I wasn't able to finish that. Could you say it in a simpler way?",
  MODEL_ERROR: 'I could not reach the menu assistant just now. Please try again.',
  INTERNAL_ERROR: 'Something went wrong on my side. Please try again.',
} as const;

function formatBdt(amountInPoisha: number): string {
  const taka = Math.floor(amountInPoisha / 100);
  const poisha = String(amountInPoisha % 100).padStart(2, '0');
  return `BDT ${taka}.${poisha}`;
}

function formatOrderSummary(order: Order): string {
  const lines = order.lines.map((line) =>
    `- ${line.name} x ${line.quantity} - ${formatBdt(line.unitPriceCents)} each; line total ${formatBdt(line.lineTotalCents)}`,
  );
  return [
    `Order summary (${order.orderId}):`,
    ...lines,
    `Total: ${formatBdt(order.totalCents)}.`,
  ].join('\n');
}

export function mapRunnerError(error: unknown): RunnerErrorMapping {
  if (error instanceof DatabaseError) {
    return { code: 'INTERNAL_ERROR', message: SAFE_RUNNER_MESSAGES.INTERNAL_ERROR };
  }
  return { code: 'MODEL_ERROR', message: SAFE_RUNNER_MESSAGES.MODEL_ERROR };
}

/** Runs one turn through the AI SDK agent and keeps its conversation in process. */
export class WaiterRunner {
  readonly agent: ToolLoopAgent<{ sessionId: string }, ToolSet>;
  readonly #logger: Logger | undefined;
  readonly #sessionStore: ConversationSessionStore;
  readonly #maxTurns: number;
  readonly #createTurnId: () => string;
  readonly #approvalWorkflow: OrderApprovalWorkflow | undefined;
  readonly #presentationService: PresentationService | undefined;

  constructor({
    tools,
    model,
    sessionStore,
    logger,
    maxTurns = DEFAULT_MAX_TURNS,
    createTurnId,
    approvalWorkflow,
    presentationService,
  }: WaiterRunnerOptions) {
    this.agent = createWaiterAgent({ tools, model, maxSteps: maxTurns });
    this.#logger = logger;
    this.#sessionStore = sessionStore;
    this.#maxTurns = maxTurns;
    this.#createTurnId = createTurnId ?? (() => `turn_${randomUUID()}`);
    this.#approvalWorkflow = approvalWorkflow;
    this.#presentationService = presentationService;
  }

  #cancelUnpresentedPendingOrder(sessionId: string, logger: Logger | undefined): void {
    try {
      this.#approvalWorkflow?.cancelPendingOrder(sessionId);
    } catch (error) {
      logger?.error('order.pending_cleanup_error', {
        errorName: error instanceof Error ? error.name : typeof error,
      });
    }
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
      session = await this.#sessionStore.getSession(sessionId);
    } catch (error) {
      if (error instanceof DatabaseError) {
        logger?.error('turn.database_error', { phase: 'load' });
        return {
          ok: false,
          code: 'INTERNAL_ERROR',
          text: SAFE_RUNNER_MESSAGES.INTERNAL_ERROR,
          turnId,
        };
      }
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
    if (this.#approvalWorkflow?.shouldHandleCustomerResponse(sessionId, input) === true) {
      const approval = this.#approvalWorkflow.submitCustomerResponse(sessionId, input);
      let approvalText: string;
      if (approval.kind === 'confirmed') {
        approvalText = `Your order is confirmed. Order ID: ${approval.order.orderId}. Total: ${formatBdt(approval.order.totalCents)}.`;
      } else if (approval.kind === 'declined') {
        approvalText = 'I cancelled that pending order. Your cart is unchanged.';
      } else if (approval.kind === 'resolved') {
        approvalText = 'That order confirmation has already been resolved. Create a new order draft to start another confirmation.';
      } else if (approval.kind === 'awaiting') {
        approvalText = `${formatOrderSummary(approval.order)}\nPlease reply yes/y to confirm or no/n to cancel.`;
      } else if (approval.kind === 'expired') {
        approvalText = 'That pending order has expired. Please create a new order draft.';
      } else if (approval.kind === 'failed') {
        approvalText = approval.message;
      } else {
        approvalText = 'There is no pending order confirmation for this conversation.';
      }
      const approvalBlocks =
        approval.kind === 'failed'
          ? []
          : (this.#presentationService?.buildApprovalBlocks(approval) ?? []);
      try {
        await this.#sessionStore.appendMessages(
          sessionId,
          [
            { role: 'user', content: input },
            { role: 'assistant', content: approvalText },
          ],
          [null, approvalBlocks.length > 0 ? approvalBlocks : null],
        );
      } catch (error) {
        logger?.error('order.approval_history_error', {
          errorName: error instanceof Error ? error.name : typeof error,
        });
      }
      if (approval.kind === 'failed') {
        logger?.error('order.approval_failed', { code: approval.code });
        return { ok: false, code: 'INTERNAL_ERROR', text: approvalText, turnId };
      }
      logger?.info('turn.end', { outcome: 'approval', responseLength: approvalText.length });
      return {
        ok: true,
        text: approvalText,
        turnId,
        ...(approvalBlocks.length > 0 ? { blocks: approvalBlocks } : {}),
      };
    }
    try {
      const result = await this.agent.generate({
        messages: [...session.messages, { role: 'user', content: input }],
        options: { sessionId },
      });

      if (
        result.finishReason === 'tool-calls' &&
        result.steps.length >= this.#maxTurns
      ) {
        this.#cancelUnpresentedPendingOrder(sessionId, logger);
        logger?.warn('turn.max_steps', { maxSteps: this.#maxTurns });
        return {
          ok: false,
          code: 'MAX_TURNS',
          text: SAFE_RUNNER_MESSAGES.MAX_TURNS,
          turnId,
        };
      }
      if (result.text.trim().length === 0) {
        this.#cancelUnpresentedPendingOrder(sessionId, logger);
        logger?.error('turn.empty_response', {});
        return {
          ok: false,
          code: 'INTERNAL_ERROR',
          text: SAFE_RUNNER_MESSAGES.INTERNAL_ERROR,
          turnId,
        };
      }

      const pendingOrder = this.#approvalWorkflow?.getPendingOrder(sessionId);
      const pendingPrompt = pendingOrder === undefined
        ? undefined
        : `${formatOrderSummary(pendingOrder)}\nPlease reply yes/y to confirm or no/n to cancel.`;
      const responseText = pendingPrompt ?? result.text;
      const blocks = this.#presentationService?.buildFromToolTrace(
        collectPresentationToolTrace(result.steps),
        { pendingOrder },
      ) ?? [];
      const assistantPresentation = blocks.length > 0 ? blocks : null;

      const storedMessages = [
        { role: 'user' as const, content: input },
        ...result.responseMessages,
        ...(pendingPrompt === undefined
          ? []
          : [{ role: 'assistant' as const, content: pendingPrompt }]),
      ];
      const presentations: (readonly PresentationBlock[] | null)[] =
        storedMessages.map(() => null);
      if (assistantPresentation !== null) {
        let targetIndex = -1;
        if (pendingPrompt !== undefined) {
          targetIndex = storedMessages.length - 1;
        } else {
          for (let index = storedMessages.length - 1; index >= 1; index -= 1) {
            if (storedMessages[index]?.role === 'assistant') {
              targetIndex = index;
              break;
            }
          }
        }
        if (targetIndex >= 0) {
          presentations[targetIndex] = assistantPresentation;
        }
      }

      await this.#sessionStore.appendMessages(
        sessionId,
        storedMessages,
        presentations,
      );
      logger?.info('turn.end', { outcome: 'ok', responseLength: responseText.length });
      return {
        ok: true,
        text: responseText,
        turnId,
        ...(blocks.length > 0 ? { blocks } : {}),
      };
    } catch (error) {
      this.#cancelUnpresentedPendingOrder(sessionId, logger);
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
