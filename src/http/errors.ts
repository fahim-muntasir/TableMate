import type { ApiError } from '@tablemate/contracts';
import { DomainError, type ToolErrorCode } from '../domain/errors.js';

export interface HttpError {
  readonly statusCode: number;
  readonly error: ApiError;
}

/**
 * Only reachable codes are mapped. A domain error outside this table is an
 * unexpected internal condition, so it is reported as a safe 500 instead of
 * guessing a client-facing status.
 */
const DOMAIN_STATUS: Readonly<Partial<Record<ToolErrorCode, number>>> = {
  VALIDATION_ERROR: 400,
  MENU_ITEM_NOT_FOUND: 404,
  RESTAURANT_NOT_FOUND: 404,
  RESTAURANT_PROFILE_NOT_FOUND: 404,
};

function internalError(): HttpError {
  return {
    statusCode: 500,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Please try again.',
      retryable: true,
    },
  };
}

export function notFoundError(): HttpError {
  return {
    statusCode: 404,
    error: {
      code: 'NOT_FOUND',
      message: 'The requested resource was not found.',
      retryable: false,
    },
  };
}

/**
 * Maps a thrown value to a bounded HTTP status and a customer-safe error body.
 * Database, provider, SQL, and stack-trace details never cross this boundary.
 */
export function toHttpError(error: unknown): HttpError {
  if (error instanceof DomainError) {
    const statusCode = DOMAIN_STATUS[error.code];

    if (statusCode !== undefined) {
      return {
        statusCode,
        error: {
          code: error.code,
          message: error.safeMessage,
          retryable: error.retryable,
        },
      };
    }
  }

  return internalError();
}
