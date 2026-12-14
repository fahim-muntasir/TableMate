import type { ApiError } from '@tablemate/contracts';
import { DomainError, type ToolErrorCode } from '../domain/errors.js';

export interface HttpError {
  readonly statusCode: number;
  readonly error: ApiError;
}

/**
 * A transport-level failure that already carries a safe status and body. It is
 * never used for business decisions; routes throw it only for request-level
 * problems such as missing guest authentication.
 */
export class HttpProblem extends Error {
  readonly statusCode: number;
  readonly error: ApiError;

  constructor(statusCode: number, error: ApiError) {
    super(error.message);
    this.name = 'HttpProblem';
    this.statusCode = statusCode;
    this.error = error;
  }
}

/**
 * Only reachable codes are mapped. A domain error outside this table is an
 * unexpected internal condition, so it is reported as a safe 500 instead of
 * guessing a client-facing status.
 */
const DOMAIN_STATUS: Readonly<Partial<Record<ToolErrorCode, number>>> = {
  VALIDATION_ERROR: 400,
  INVALID_QUANTITY: 400,
  MENU_ITEM_NOT_FOUND: 404,
  CART_ITEM_NOT_FOUND: 404,
  ORDER_NOT_FOUND: 404,
  RESTAURANT_NOT_FOUND: 404,
  RESTAURANT_PROFILE_NOT_FOUND: 404,
  ITEM_UNAVAILABLE: 409,
  INSUFFICIENT_STOCK: 409,
  CART_LIMIT_EXCEEDED: 409,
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

/** Missing, malformed, tampered, or expired guest cookie. */
export function unauthorizedError(): HttpProblem {
  return new HttpProblem(401, {
    code: 'UNAUTHORIZED',
    message: 'A valid guest session is required.',
    retryable: false,
  });
}

/**
 * Fastify rejects malformed JSON and oversized bodies before a route runs. Those
 * are client errors, not internal failures, so map them to a safe 4xx.
 */
function clientRequestError(error: unknown): HttpError | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  const code = (error as { code?: unknown }).code;
  const statusCode = (error as { statusCode?: unknown }).statusCode;
  if (
    typeof code !== 'string' ||
    !code.startsWith('FST_') ||
    typeof statusCode !== 'number' ||
    statusCode < 400 ||
    statusCode >= 500
  ) {
    return undefined;
  }

  if (statusCode === 413) {
    return {
      statusCode: 413,
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'The request is too large.',
        retryable: false,
      },
    };
  }

  return {
    statusCode: 400,
    error: {
      code: 'VALIDATION_ERROR',
      message: 'The request could not be accepted.',
      retryable: false,
    },
  };
}

/**
 * Maps a thrown value to a bounded HTTP status and a customer-safe error body.
 * Database, provider, SQL, and stack-trace details never cross this boundary.
 */
export function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpProblem) {
    return { statusCode: error.statusCode, error: error.error };
  }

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

  return clientRequestError(error) ?? internalError();
}
