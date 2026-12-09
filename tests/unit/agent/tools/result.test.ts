import { describe, expect, it, vi } from 'vitest';
import { DomainError, validationError } from '../../../../src/domain/errors.js';
import { RetrievalError } from '../../../../src/domain/retrieval.js';
import {
  internalToolError,
  runTool,
  runToolAsync,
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

describe('runToolAsync', () => {
  it('awaits the operation and returns the success envelope', async () => {
    await expect(
      runToolAsync('search_restaurant_knowledge', undefined, async () => ['a']),
    ).resolves.toEqual({ ok: true, data: ['a'] });
  });

  it('maps a DomainError to its safe code and message', async () => {
    await expect(
      runToolAsync('search_restaurant_knowledge', undefined, async () => {
        throw new DomainError('KNOWLEDGE_CATEGORY_NOT_FOUND');
      }),
    ).resolves.toEqual({
      ok: false,
      error: {
        code: 'KNOWLEDGE_CATEGORY_NOT_FOUND',
        message: 'That knowledge category does not exist for this restaurant.',
        retryable: false,
      },
    });
  });

  it('maps a retrieval provider failure to a retryable knowledge error', async () => {
    const logger = createTestLogger();

    const result = await runToolAsync(
      'search_restaurant_knowledge',
      logger,
      async () => {
        throw new RetrievalError('RETRIEVAL_EMBEDDING_FAILED');
      },
    );

    expect(result).toEqual({
      ok: false,
      error: {
        code: 'KNOWLEDGE_RETRIEVAL_FAILED',
        message: 'Restaurant knowledge is unavailable right now.',
        retryable: true,
      },
    });
    expect(logger.warn).toHaveBeenCalledWith('tool.retrieval_error', {
      tool: 'search_restaurant_knowledge',
      code: 'RETRIEVAL_EMBEDDING_FAILED',
      retryable: true,
    });
  });

  it('keeps a retrieval mismatch non-retryable', async () => {
    const result = await runToolAsync(
      'search_restaurant_knowledge',
      undefined,
      async () => {
        throw new RetrievalError('RETRIEVAL_EMBEDDING_MISMATCH');
      },
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'KNOWLEDGE_RETRIEVAL_FAILED', retryable: false },
    });
  });

  it('hides unexpected error details and logs only the error name', async () => {
    const logger = createTestLogger();

    const result = await runToolAsync(
      'search_restaurant_knowledge',
      logger,
      async () => {
        throw new Error('postgres://secret failed at C:\\src\\db.ts');
      },
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'INTERNAL_ERROR', retryable: true },
    });
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(logger.error).toHaveBeenCalledWith('tool.unexpected_error', {
      tool: 'search_restaurant_knowledge',
      errorName: 'Error',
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
