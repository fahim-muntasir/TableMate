import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
import { createWaiterRunner, MAX_INPUT_LENGTH, mapRunnerError } from '../../../src/agent/runner.js';
import { createMenuTools } from '../../../src/agent/tools/index.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import type { Logger } from '../../../src/logging/logger.js';

const tools = createMenuTools({ menuService: createMenuService() });
type MockResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;

function textResponse(text: string): MockResult {
  return {
      content: [{ type: 'text', text }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 2, text: 2, reasoning: 0 },
      },
      warnings: [],
  };
}

function textModel(text: string): MockLanguageModelV4 {
  return new MockLanguageModelV4({ doGenerate: textResponse(text) });
}

function createTestLogger(): Logger {
  const logger: Logger = {
    debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(),
    child: vi.fn(() => logger),
  };
  return logger;
}

describe('mapRunnerError', () => {
  it('maps model errors to a safe customer message', () => {
    const error = new Error('provider failed with a secret at C:\\private\\provider.js');
    expect(mapRunnerError(error)).toEqual({
      code: 'MODEL_ERROR',
      message: 'I could not reach the menu assistant just now. Please try again.',
    });
    expect(mapRunnerError(error).message).not.toContain('secret');
    expect(mapRunnerError(error).message).not.toContain('provider.js');
  });
});

describe('WaiterRunner', () => {
  it('runs a mocked Gemini model turn and returns its final text', async () => {
    const logger = createTestLogger();
    const model = textModel('Hello there.');
    const runner = createWaiterRunner({ tools, model, logger, createTurnId: () => 'turn_test_1' });

    await expect(runner.runTurn('Hi')).resolves.toEqual({
      ok: true,
      text: 'Hello there.',
      turnId: 'turn_test_1',
    });
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(logger.child).toHaveBeenCalledWith({ turnId: 'turn_test_1' });
    expect(logger.info).toHaveBeenCalledWith('turn.start', { inputLength: 2 });
    expect(logger.info).toHaveBeenCalledWith('turn.end', { outcome: 'ok', responseLength: 12 });
  });

  it('rejects empty and oversized requests without contacting the model', async () => {
    const model = textModel('unused');
    const runner = createWaiterRunner({ tools, model });

    const empty = await runner.runTurn('  ');
    const long = await runner.runTurn('x'.repeat(MAX_INPUT_LENGTH + 1));

    expect(empty).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(long).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it('keeps conversation history between turns', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [textResponse('First response.'), textResponse('Follow up response.')],
    });
    const runner = createWaiterRunner({ tools, model });

    await runner.runTurn('First question');
    await runner.runTurn('Follow up');

    expect(model.doGenerateCalls).toHaveLength(2);
    expect(model.doGenerateCalls[1]?.prompt).toHaveLength(4);
  });
});
