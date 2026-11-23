import { describe, expect, it, vi } from 'vitest';
import { DomainError, validationError } from '../../../../src/domain/errors.js';
import {
  internalToolError,
  invalidToolInputFallback,
  runTool,
  toolSuccess,
} from '../../../../src/agent/tools/result.js';
import type { Logger } from '../../../../src/logging/logger.js';

function createTestLogger(): Logger {
  const logger: Logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: () => logger,
  };

  return logger;
}

describe('toolSuccess', () => {
  it('wraps data in the success envelope', () => {
    expect(toolSuccess({ value: 42 })).toEqual({
      ok: true,
      data: { value: 42 },
    });
  });
});

describe('runTool', () => {
  it('returns the operation result on success', () => {
    expect(runTool('get_menu', undefined, () => ['a', 'b'])).toEqual({
      ok: true,
      data: ['a', 'b'],
    });
  });

  it('maps a DomainError to its code, safe message, and retryable flag', () => {
    const result = runTool('get_menu_item', undefined, () => {
      throw new DomainError('MENU_ITEM_NOT_FOUND', 'That dish is not on the menu.');
    });

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'MENU_ITEM_NOT_FOUND',
        message: 'That dish is not on the menu.',
        retryable: false,
      },
    });
  });

  it('maps a validation DomainError without exposing internals', () => {
    const result = runTool('filter_menu', undefined, () => {
      throw validationError('maxPriceCents: must be non-negative');
    });

    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.error.code).toBe('VALIDATION_ERROR');
      expect(result.error.message).not.toMatch(/[A-Za-z]:\\|\/src\/|node_modules/);
    }
  });

  it('maps an unexpected error to INTERNAL_ERROR and logs only safe fields', () => {
    const logger = createTestLogger();
    const sensitiveMessage =
      'provider failed with sk-abcdefghijklmnop at C:\\secret\\provider.js';

    const result = runTool('get_menu', logger, () => {
      throw new Error(sensitiveMessage);
    });

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: expect.any(String),
        retryable: true,
      },
    });

    if (!result.ok) {
      expect(result.error.message).not.toContain('sk-abcdefghijklmnop');
      expect(result.error.message).not.toContain('C:\\secret');
    }

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith('tool.unexpected_error', {
      tool: 'get_menu',
      errorName: 'Error',
    });
    expect(JSON.stringify(vi.mocked(logger.error).mock.calls)).not.toContain(
      'sk-abcdefghijklmnop',
    );
  });

  it('handles a non-Error thrown value', () => {
    const logger = createTestLogger();
    const result = runTool('check_availability', logger, () => {
      throw 'not an error';
    });

    expect(result.ok).toBe(false);
    expect(logger.error).toHaveBeenCalledWith('tool.unexpected_error', {
      tool: 'check_availability',
      errorName: 'string',
    });
  });

  it('still returns INTERNAL_ERROR when no logger is supplied', () => {
    const result = runTool('get_menu', undefined, () => {
      throw new Error('boom');
    });

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: expect.any(String),
        retryable: true,
      },
    });
  });
});

describe('internalToolError', () => {
  it('returns a retryable INTERNAL_ERROR envelope with a safe message', () => {
    const result = internalToolError();

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: expect.any(String),
        retryable: true,
      },
    });

    if (!result.ok) {
      expect(result.error.message).not.toMatch(/[A-Za-z]:\\|\/src\/|stack/i);
    }
  });
});

describe('invalidToolInputFallback', () => {
  it('returns a JSON VALIDATION_ERROR envelope', () => {
    const parsed = JSON.parse(invalidToolInputFallback()) as unknown;

    expect(parsed).toEqual({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: expect.any(String),
        retryable: false,
      },
    });
  });
});
