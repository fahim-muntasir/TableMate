import { DomainError, type ToolErrorCode } from '../../domain/errors.js';
import type { Logger } from '../../logging/logger.js';

/**
 * Every tool returns this envelope so the model can check `ok` before treating
 * a call as successful. Failures carry a stable code and a customer-safe
 * message; internal details never cross the tool boundary.
 */

export interface ToolErrorPayload {
  readonly code: ToolErrorCode;
  readonly message: string;
  readonly retryable: boolean;
}

export type ToolResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: ToolErrorPayload };

export function toolSuccess<T>(data: T): ToolResult<T> {
  return { ok: true, data };
}

function toolFailure(error: DomainError): ToolResult<never> {
  return {
    ok: false,
    error: {
      code: error.code,
      message: error.safeMessage,
      retryable: error.retryable,
    },
  };
}

export function internalToolError(): ToolResult<never> {
  return {
    ok: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Please try again.',
      retryable: true,
    },
  };
}

/**
 * Runs one service call and maps its outcome to the envelope. Domain errors are
 * expected failures and keep their safe message; anything else is logged by
 * name only (never by message) and reported as an internal error.
 */
export function runTool<T>(
  toolName: string,
  logger: Logger | undefined,
  operation: () => T,
): ToolResult<T> {
  try {
    return toolSuccess(operation());
  } catch (error) {
    if (error instanceof DomainError) {
      return toolFailure(error);
    }

    logger?.error('tool.unexpected_error', {
      tool: toolName,
      errorName: error instanceof Error ? error.name : typeof error,
    });

    return internalToolError();
  }
}

/**
 * Fallback used when the SDK rejects the model's arguments before `execute`
 * runs. Returning the same envelope keeps the failure shape predictable.
 */
export function invalidToolInputFallback(): string {
  const result: ToolResult<never> = {
    ok: false,
    error: {
      code: 'VALIDATION_ERROR',
      message:
        'The tool arguments were not valid. Use only the documented fields with values in range, then try again.',
      retryable: false,
    },
  };

  return JSON.stringify(result);
}
