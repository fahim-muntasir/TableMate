import {
  MaxTurnsExceededError,
  ModelBehaviorError,
  ModelRefusalError,
  ModelTimeoutError,
  ToolCallError,
  ToolTimeoutError,
  UserError,
} from '@openai/agents';
import {
  ScriptedModel,
  assistantMessage,
  functionCall,
} from '@openai/agents/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  createWaiterRunner,
  mapRunnerError,
  MAX_INPUT_LENGTH,
} from '../../../src/agent/runner.js';
import { createMenuTools } from '../../../src/agent/tools/index.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import type { Logger } from '../../../src/logging/logger.js';

const tools = Object.values(
  createMenuTools({ menuService: createMenuService() }),
);

function createTestLogger(): Logger {
  const logger: Logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(() => logger),
  };

  return logger;
}

describe('mapRunnerError', () => {
  it.each([
    [new MaxTurnsExceededError('too many turns'), 'MAX_TURNS'],
    [new ModelBehaviorError('bad behavior'), 'MODEL_BEHAVIOR'],
    [new ModelRefusalError('refused'), 'MODEL_REFUSAL'],
    [new ModelTimeoutError({ timeoutMs: 1_000 }), 'MODEL_TIMEOUT'],
    [
      new ToolTimeoutError({ toolName: 'get_menu', timeoutMs: 1_000 }),
      'TOOL_TIMEOUT',
    ],
    [new ToolCallError('tool failed', new Error('boom')), 'TOOL_CALL'],
    [new UserError('bad config'), 'USER_ERROR'],
    [new Error('unexpected'), 'INTERNAL_ERROR'],
    ['not an error', 'INTERNAL_ERROR'],
  ] as const)('maps %s to %s', (error, code) => {
    const mapping = mapRunnerError(error);

    expect(mapping.code).toBe(code);
    expect(mapping.message.length).toBeGreaterThan(0);
    expect(mapping.message).not.toMatch(
      /[A-Za-z]:\\|\/src\/|node_modules|sk-[A-Za-z0-9]{8,}/,
    );
  });

  it('never exposes the raw error message', () => {
    const secretMessage =
      'provider failed with sk-abcdefghijklmnop at C:\\secret\\provider.js';
    const mapping = mapRunnerError(new Error(secretMessage));

    expect(mapping.message).not.toContain('sk-abcdefghijklmnop');
    expect(mapping.message).not.toContain('C:\\secret');
    expect(mapping.message).not.toContain('provider.js');
  });
});

describe('WaiterRunner', () => {
  it('runs a turn and returns the final text', async () => {
    const logger = createTestLogger();
    const model = new ScriptedModel([[assistantMessage('Hello there.')]]);
    const runner = createWaiterRunner({
      tools,
      model,
      logger,
      createTurnId: () => 'turn_test_1',
    });

    const result = await runner.runTurn('Hi');

    expect(result).toEqual({
      ok: true,
      text: 'Hello there.',
      turnId: 'turn_test_1',
    });
    expect(logger.child).toHaveBeenCalledWith({ turnId: 'turn_test_1' });
    expect(logger.info).toHaveBeenCalledWith('turn.start', {
      inputLength: 2,
    });
    expect(logger.info).toHaveBeenCalledWith('turn.end', {
      outcome: 'ok',
      responseLength: 12,
    });
    model.assertComplete();
  });

  it('rejects empty input without calling the model', async () => {
    const logger = createTestLogger();
    const model = new ScriptedModel([]);
    const runner = createWaiterRunner({
      tools,
      model,
      logger,
      createTurnId: () => 'turn_empty',
    });

    const result = await runner.runTurn('   ');

    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.code).toBe('INVALID_INPUT');
      expect(result.text).toMatch(/enter a message/i);
    }

    expect(model.calls).toHaveLength(0);
    expect(logger.warn).toHaveBeenCalledWith('turn.rejected', {
      reason: 'empty_input',
    });
    model.assertComplete();
  });

  it('rejects oversized input without calling the model', async () => {
    const model = new ScriptedModel([]);
    const runner = createWaiterRunner({
      tools,
      model,
      maxTurns: 12,
      createTurnId: () => 'turn_long',
    });

    const result = await runner.runTurn('x'.repeat(MAX_INPUT_LENGTH + 1));

    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.code).toBe('INVALID_INPUT');
      expect(result.text).toMatch(/too long/i);
    }

    expect(model.calls).toHaveLength(0);
    model.assertComplete();
  });

  it('maps an SDK failure to a safe turn result', async () => {
    const model = new ScriptedModel([
      [functionCall('get_menu', {}, { callId: 'call_max_turns' })],
    ]);
    const runner = createWaiterRunner({
      tools,
      model,
      maxTurns: 1,
      createTurnId: () => 'turn_failure',
    });

    const result = await runner.runTurn('Hello');

    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.code).toBe('MAX_TURNS');
      expect(result.text).not.toMatch(
        /[A-Za-z]:\\|\/src\/|node_modules|sk-[A-Za-z0-9]{8,}/,
      );
    }

    model.assertComplete();
  });
});
