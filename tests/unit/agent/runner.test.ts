import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
import { createWaiterRunner, MAX_INPUT_LENGTH, mapRunnerError } from '../../../src/agent/runner.js';
import { createMenuTools } from '../../../src/agent/tools/index.js';
import { DatabaseError } from '../../../src/db/errors.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createConversationSessionStore } from '../../../src/session/conversation-session-store.js';
import type { Logger } from '../../../src/logging/logger.js';
import { createInMemorySessionRepository } from '../../helpers/in-memory-repositories.js';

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

let nextSessionNumber = 1;

async function createTestSessions() {
  const sessionStore = createConversationSessionStore({
    repository: createInMemorySessionRepository(),
    createId: () =>
      `00000000-0000-4000-8000-${String(nextSessionNumber++).padStart(12, '0')}`,
  });
  const sessionId = (await sessionStore.createSession()).sessionId;
  return { sessionStore, sessionId };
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

  it('maps database errors to a safe internal error', () => {
    expect(mapRunnerError(new DatabaseError())).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong on my side. Please try again.',
    });
  });
});

describe('WaiterRunner', () => {
  it('runs a mocked Gemini model turn and returns its final text', async () => {
    const logger = createTestLogger();
    const model = textModel('Hello there.');
    const { sessionStore, sessionId } = await createTestSessions();
    const runner = createWaiterRunner({ tools, model, sessionStore, logger, createTurnId: () => 'turn_test_1' });

    await expect(runner.runTurn('Hi', sessionId)).resolves.toEqual({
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
    const { sessionStore, sessionId } = await createTestSessions();
    const runner = createWaiterRunner({ tools, model, sessionStore });

    const empty = await runner.runTurn('  ', sessionId);
    const long = await runner.runTurn('x'.repeat(MAX_INPUT_LENGTH + 1), sessionId);

    expect(empty).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(long).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it('keeps conversation history between turns', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [textResponse('First response.'), textResponse('Follow up response.')],
    });
    const { sessionStore, sessionId } = await createTestSessions();
    const runner = createWaiterRunner({ tools, model, sessionStore });

    await runner.runTurn('First question', sessionId);
    await runner.runTurn('Follow up', sessionId);

    expect(model.doGenerateCalls).toHaveLength(2);
    expect(model.doGenerateCalls[1]?.prompt).toHaveLength(4);
    expect((await sessionStore.getSession(sessionId)).messages).toHaveLength(4);
  });

  it('keeps separate histories for independent sessions', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [
        textResponse('Session A response.'),
        textResponse('Session B response.'),
        textResponse('Session A follow-up response.'),
      ],
    });
    const sessionStore = createConversationSessionStore({
      repository: createInMemorySessionRepository(),
      createId: (() => {
        let id = 10;
        return () =>
          `00000000-0000-4000-8000-${String(id++).padStart(12, '0')}`;
      })(),
    });
    const sessionA = (await sessionStore.createSession()).sessionId;
    const sessionB = (await sessionStore.createSession()).sessionId;
    const runner = createWaiterRunner({ tools, model, sessionStore });

    await runner.runTurn('A private question', sessionA);
    await runner.runTurn('B separate question', sessionB);
    await runner.runTurn('A follow-up', sessionA);

    const promptForB = JSON.stringify(model.doGenerateCalls[1]?.prompt);
    const promptForAFollowUp = JSON.stringify(model.doGenerateCalls[2]?.prompt);
    expect(promptForB).toContain('B separate question');
    expect(promptForB).not.toContain('A private question');
    expect(promptForAFollowUp).toContain('A private question');
    expect(promptForAFollowUp).toContain('A follow-up');
    expect(promptForAFollowUp).not.toContain('B separate question');
  });

  it('handles missing, malformed, and unknown session IDs without calling the model', async () => {
    const model = textModel('unused');
    const { sessionStore } = await createTestSessions();
    const runner = createWaiterRunner({ tools, model, sessionStore });

    const missing = await runner.runTurn('Hello');
    const malformed = await runner.runTurn('Hello', 'bad-id');
    const unknown = await runner.runTurn(
      'Hello',
      'session_ffffffff-ffff-4fff-8fff-ffffffffffff',
    );

    expect(missing).toMatchObject({ ok: false, code: 'INVALID_SESSION' });
    expect(malformed).toMatchObject({ ok: false, code: 'INVALID_SESSION' });
    expect(unknown).toMatchObject({ ok: false, code: 'SESSION_NOT_FOUND' });
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it('returns a safe internal error when session loading fails', async () => {
    const model = textModel('unused');
    const repository = createInMemorySessionRepository();
    const sessionStore = createConversationSessionStore({
      repository: {
        ...repository,
        async findSession() {
          throw new DatabaseError();
        },
      },
      createId: () => '00000000-0000-4000-8000-000000000099',
    });
    const sessionId = (await sessionStore.createSession()).sessionId;
    const runner = createWaiterRunner({ tools, model, sessionStore });

    await expect(runner.runTurn('Hello', sessionId)).resolves.toMatchObject({
      ok: false,
      code: 'INTERNAL_ERROR',
    });
    expect(model.doGenerateCalls).toHaveLength(0);
  });
});
