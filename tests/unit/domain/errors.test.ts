import { describe, expect, it } from 'vitest';
import {
  DomainError,
  TOOL_ERROR_CODES,
  menuItemNotFound,
  validationError,
} from '../../../src/domain/errors.js';

describe('DomainError', () => {
  it('exposes the documented error codes', () => {
    expect(TOOL_ERROR_CODES).toEqual([
      'VALIDATION_ERROR',
      'MENU_ITEM_NOT_FOUND',
      'ITEM_UNAVAILABLE',
      'INSUFFICIENT_STOCK',
      'INVALID_QUANTITY',
      'CART_EMPTY',
      'CART_ITEM_NOT_FOUND',
      'CART_LIMIT_EXCEEDED',
      'DRAFT_NOT_FOUND',
      'DRAFT_STALE',
      'CONFIRMATION_REQUIRED',
      'CONFIRMATION_EXPIRED',
      'CONFIRMATION_ALREADY_USED',
      'ORDER_ALREADY_PLACED',
      'ORDER_NOT_FOUND',
      'ORDER_EXPIRED',
      'ORDER_CANCELLED',
      'ORDER_ALREADY_CONFIRMED',
      'ORDER_INVALID_STATE',
      'ORDER_STALE',
      'ORDER_ID_COLLISION',
      'SESSION_NOT_FOUND',
      'UNAUTHORIZED_SESSION_ACCESS',
      'RESTAURANT_NOT_FOUND',
      'RESTAURANT_ALREADY_EXISTS',
      'RESTAURANT_PROFILE_NOT_FOUND',
      'KNOWLEDGE_CATEGORY_NOT_FOUND',
      'KNOWLEDGE_DOCUMENT_NOT_FOUND',
      'KNOWLEDGE_DOCUMENT_ALREADY_EXISTS',
      'KNOWLEDGE_RETRIEVAL_FAILED',
      'INTERNAL_ERROR',
    ]);
  });

  it('marks only INSUFFICIENT_STOCK and INTERNAL_ERROR as retryable', () => {
    const retryable = TOOL_ERROR_CODES.filter(
      (code) => new DomainError(code).retryable,
    );

    expect(retryable).toEqual(['INSUFFICIENT_STOCK', 'INTERNAL_ERROR']);
  });

  it('is an Error with a customer-safe default message for every code', () => {
    for (const code of TOOL_ERROR_CODES) {
      const error = new DomainError(code);

      expect(error, code).toBeInstanceOf(Error);
      expect(error, code).toBeInstanceOf(DomainError);
      expect(error.name, code).toBe('DomainError');
      expect(error.code, code).toBe(code);
      expect(error.safeMessage.length, code).toBeGreaterThan(0);
      expect(error.message, code).toBe(error.safeMessage);
      expect(error.safeMessage, code).not.toContain('node_modules');
      expect(error.safeMessage, code).not.toMatch(/\.ts\b/);
      expect(error.safeMessage, code).not.toContain('    at ');
    }
  });

  it('accepts a custom safe message', () => {
    const error = new DomainError('VALIDATION_ERROR', 'limit must be 1-50');

    expect(error.message).toBe('limit must be 1-50');
    expect(error.safeMessage).toBe('limit must be 1-50');
  });

  it('keeps a cause without exposing it in the message', () => {
    const cause = new Error('provider payload with internal details');
    const error = new DomainError('INTERNAL_ERROR', undefined, { cause });

    expect(error.cause).toBe(cause);
    expect(error.message).not.toContain('provider payload');
  });
});

describe('error factories', () => {
  it('builds validation errors', () => {
    const error = validationError('Invalid menu filters: limit: Too small');

    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.retryable).toBe(false);
    expect(error.safeMessage).toBe('Invalid menu filters: limit: Too small');
  });

  it('builds menu item not found errors with the requested ID', () => {
    const error = menuItemNotFound('unknown_dish');

    expect(error.code).toBe('MENU_ITEM_NOT_FOUND');
    expect(error.retryable).toBe(false);
    expect(error.safeMessage).toBe('Menu item "unknown_dish" was not found.');
  });
});
