import { describe, expect, it } from 'vitest';
import type { WaiterRunner, WaiterTurnResult } from '../../../src/agent/runner.js';
import { createCartService } from '../../../src/services/cart.service.js';
import { createCustomerSessionService } from '../../../src/services/customer-session.service.js';
import { createMenuService } from '../../../src/services/menu.service.js';
import { createConversationSessionStore } from '../../../src/session/conversation-session-store.js';
import {
  createTelegramMessageHandler,
  TELEGRAM_EMPTY,
  TELEGRAM_HELP,
  TELEGRAM_PRIVATE_ONLY,
  TELEGRAM_RESET,
  TELEGRAM_SAFE_ERROR,
  TELEGRAM_TEXT_ONLY,
  TELEGRAM_TOO_LONG,
  TELEGRAM_UNKNOWN_COMMAND,
  TELEGRAM_WELCOME,
} from '../../../src/telegram/message-handler.js';
import { createTelegramSessionRegistry } from '../../../src/telegram/session-registry.js';
import {
  createInMemoryCustomerRepository,
  createInMemorySessionRepository,
} from '../../helpers/in-memory-repositories.js';

type RunTurn = Pick<WaiterRunner, 'runTurn'>['runTurn'];

function ok(text: string): WaiterTurnResult {
  return { ok: true, text, turnId: 'turn_test' };
}

function createHarness(runTurn: RunTurn) {
  let nextId = 1;
  const sessionRepository = createInMemorySessionRepository();
  const customerRepository = createInMemoryCustomerRepository();
  const sessionStore = createConversationSessionStore({
    repository: sessionRepository,
    createId: () => `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
  });
  const cartService = createCartService(createMenuService());
  const customerSessionService = createCustomerSessionService({
    customerRepository,
    sessionRepository,
    sessionStore,
    cartService,
  });
  const sessionRegistry = createTelegramSessionRegistry({ customerSessionService });
  const handler = createTelegramMessageHandler({
    runner: { runTurn },
    sessionRegistry,
  });
  return { handler, sessionRegistry, sessionStore, cartService };
}

function message(text: string, telegramUserId = 1001, chatType = 'private') {
  return { telegramUserId, chatType, text };
}

describe('telegram message handler', () => {
  it('welcomes the user and creates a session on /start', async () => {
    const { handler, sessionRegistry } = createHarness(async (text) => ok(text));

    await expect(handler.handle(message('/start'))).resolves.toBe(TELEGRAM_WELCOME);
    expect(await sessionRegistry.getSessionId(1001)).toMatch(/^session_/);
  });

  it('returns help without calling the model', async () => {
    let calls = 0;
    const { handler } = createHarness(async (text) => {
      calls += 1;
      return ok(text);
    });

    await expect(handler.handle(message('/help'))).resolves.toBe(TELEGRAM_HELP);
    expect(calls).toBe(0);
  });

  it('resets the conversation and clears the cart', async () => {
    const { handler, sessionRegistry, cartService } = createHarness(async (text) => ok(text));
    const oldSessionId = await sessionRegistry.getSessionId(1001);
    cartService.addItem(oldSessionId, 'vegetable_samosa', 1);

    await expect(handler.handle(message('/reset'))).resolves.toBe(TELEGRAM_RESET);

    const newSessionId = await sessionRegistry.getSessionId(1001);
    expect(newSessionId).not.toBe(oldSessionId);
    expect(cartService.getCart(newSessionId).itemCount).toBe(0);
  });

  it('rejects unknown commands', async () => {
    const { handler } = createHarness(async (text) => ok(text));

    await expect(handler.handle(message('/unknown'))).resolves.toBe(
      TELEGRAM_UNKNOWN_COMMAND,
    );
  });

  it('rejects non-private chats', async () => {
    let calls = 0;
    const { handler } = createHarness(async (text) => {
      calls += 1;
      return ok(text);
    });

    await expect(handler.handle(message('hello', 1001, 'group'))).resolves.toBe(
      TELEGRAM_PRIVATE_ONLY,
    );
    expect(calls).toBe(0);
  });

  it('rejects empty and over-long text', async () => {
    const { handler } = createHarness(async (text) => ok(text));

    await expect(handler.handle(message('   '))).resolves.toBe(TELEGRAM_EMPTY);
    await expect(handler.handle(message('x'.repeat(2_001)))).resolves.toBe(
      TELEGRAM_TOO_LONG,
    );
  });

  it('returns only plain text when a turn also carries presentation blocks', async () => {
    const { handler } = createHarness(async () => ({
      ok: true,
      text: 'Here is the menu.',
      turnId: 'turn_test',
      blocks: [
        {
          type: 'notice',
          tone: 'info',
          text: 'Visual information is web-only.',
        },
      ],
    }));

    await expect(handler.handle(message('Show me the menu.'))).resolves.toBe(
      'Here is the menu.',
    );
  });

  it('passes normal text to the runner with the mapped session', async () => {
    const seen: Array<{ text: string; sessionId: string | undefined }> = [];
    const { handler, sessionRegistry } = createHarness(async (text, sessionId) => {
      seen.push({ text, sessionId });
      return ok(`reply to ${text}`);
    });

    await expect(handler.handle(message('  hello  '))).resolves.toBe('reply to hello');

    expect(seen).toEqual([
      { text: 'hello', sessionId: await sessionRegistry.getSessionId(1001) },
    ]);
  });

  it('keeps each Telegram user in a separate session', async () => {
    const sessions: string[] = [];
    const { handler } = createHarness(async (text, sessionId) => {
      sessions.push(sessionId ?? '');
      return ok(text);
    });

    await handler.handle(message('first user', 1001));
    await handler.handle(message('second user', 1002));
    await handler.handle(message('first user again', 1001));

    expect(sessions[0]).toBe(sessions[2]);
    expect(sessions[1]).not.toBe(sessions[0]);
  });

  it('returns the runner safe text when the runner reports a handled error', async () => {
    const { handler } = createHarness(async () => ({
      ok: false,
      code: 'MODEL_ERROR',
      text: 'Provider is unavailable.',
      turnId: 'turn_test',
    }));

    await expect(handler.handle(message('hello'))).resolves.toBe(
      'Provider is unavailable.',
    );
  });

  it('returns a safe message when the runner throws', async () => {
    const { handler } = createHarness(async () => {
      throw new Error('raw provider failure with secret');
    });

    await expect(handler.handle(message('hello'))).resolves.toBe(TELEGRAM_SAFE_ERROR);
  });

  it('serializes concurrent messages from the same user', async () => {
    let active = 0;
    let maxActive = 0;
    const { handler } = createHarness(async (text) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return ok(text);
    });

    await Promise.all([
      handler.handle(message('one')),
      handler.handle(message('two')),
    ]);

    expect(maxActive).toBe(1);
  });
});

describe('telegram text-only notice', () => {
  it('is exported for the bot adapter', () => {
    expect(TELEGRAM_TEXT_ONLY).toMatch(/text message/i);
  });
});
