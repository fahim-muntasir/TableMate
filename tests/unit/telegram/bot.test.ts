import { BotError, GrammyError } from 'grammy';
import type { BotFullInfo, Update } from 'grammy/types';
import { describe, expect, it } from 'vitest';
import { createLogger } from '../../../src/logging/logger.js';
import {
  createTelegramBot,
  splitTelegramMessage,
  summarizeTelegramError,
  TELEGRAM_MAX_MESSAGE_LENGTH,
} from '../../../src/telegram/bot.js';
import {
  TELEGRAM_SAFE_ERROR,
  type TelegramMessageHandler,
} from '../../../src/telegram/message-handler.js';

const BOT_INFO: BotFullInfo = {
  id: 1,
  is_bot: true,
  first_name: 'TableMate',
  username: 'tablemate_test_bot',
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_guest_queries: false,
  supports_inline_queries: false,
  needs_inline_query_location: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
  allows_users_to_create_topics: false,
  has_topic_sidebar: false,
  can_manage_bots: false,
  supports_join_request_queries: false,
};

function privateMessage(text: string, userId = 1001, updateId = 1): Update {
  return {
    update_id: updateId,
    message: {
      message_id: updateId,
      date: 0,
      chat: { id: userId, type: 'private', first_name: 'Test' },
      from: { id: userId, is_bot: false, first_name: 'Test' },
      text,
    },
  };
}

function createBot(handler: TelegramMessageHandler) {
  const sent: Array<{ chatId: number; text: string }> = [];
  const logs: string[] = [];
  const logger = createLogger({
    level: 'debug',
    write: (line) => logs.push(line),
  });
  const bot = createTelegramBot({
    token: '123:test-token',
    handler,
    botInfo: BOT_INFO,
    logger,
  });

  bot.api.config.use(async (_prev, method, payload) => {
    if (method !== 'sendMessage') {
      throw new Error(`Unexpected Telegram API method: ${method}`);
    }
    const { chat_id, text } = payload as { chat_id: number; text: string };
    sent.push({ chatId: chat_id, text });
    return {
      ok: true,
      result: {
        message_id: sent.length,
        date: 0,
        chat: { id: chat_id, type: 'private' as const, first_name: 'Test' },
        text,
      },
    } as never;
  });

  return { bot, sent, logs };
}

describe('telegram bot adapter', () => {
  it('routes private text messages through the handler and sends the reply', async () => {
    const seen: Array<{ telegramUserId: number; chatType: string; text: string }> = [];
    const { bot, sent } = createBot({
      async handle(message) {
        seen.push(message);
        return `echo: ${message.text}`;
      },
    });

    await bot.handleUpdate(privateMessage('hello'));

    expect(seen).toEqual([
      { telegramUserId: 1001, chatType: 'private', text: 'hello' },
    ]);
    expect(sent).toEqual([{ chatId: 1001, text: 'echo: hello' }]);
  });

  it('sends a text-only notice for non-text messages', async () => {
    let calls = 0;
    const { bot, sent } = createBot({
      async handle() {
        calls += 1;
        return 'unused';
      },
    });

    await bot.handleUpdate({
      update_id: 2,
      message: {
        message_id: 2,
        date: 0,
        chat: { id: 1001, type: 'private', first_name: 'Test' },
        from: { id: 1001, is_bot: false, first_name: 'Test' },
        sticker: {
          file_id: 'sticker',
          file_unique_id: 'unique',
          type: 'regular',
          width: 1,
          height: 1,
          is_animated: false,
          is_video: false,
        },
      },
    } as Update);

    expect(calls).toBe(0);
    expect(sent).toEqual([{ chatId: 1001, text: 'Please send a text message.' }]);
  });

  it('ignores messages from bots', async () => {
    let calls = 0;
    const { bot, sent } = createBot({
      async handle() {
        calls += 1;
        return 'unused';
      },
    });

    await bot.handleUpdate({
      update_id: 3,
      message: {
        message_id: 3,
        date: 0,
        chat: { id: 1001, type: 'private', first_name: 'Test' },
        from: { id: 1001, is_bot: true, first_name: 'Bot' },
        text: 'hello',
      },
    });

    expect(calls).toBe(0);
    expect(sent).toEqual([]);
  });

  it('splits long replies into Telegram-sized chunks', async () => {
    const longReply = `${'a'.repeat(3_000)}\n${'b'.repeat(3_000)}`;
    const { bot, sent } = createBot({
      async handle() {
        return longReply;
      },
    });

    await bot.handleUpdate(privateMessage('menu'));

    expect(sent.length).toBe(2);
    expect(sent.every(({ text }) => text.length <= TELEGRAM_MAX_MESSAGE_LENGTH)).toBe(true);
    expect(sent.map(({ text }) => text).join('\n')).toBe(longReply);
  });

  it('keeps a single chunk when the reply fits', () => {
    expect(splitTelegramMessage('short')).toEqual(['short']);
  });

  it('splits an over-long line at the limit', () => {
    expect(splitTelegramMessage('x'.repeat(10), 4)).toEqual([
      'xxxx',
      'xxxx',
      'xx',
    ]);
  });

  it('keeps surrogate pairs intact when splitting', () => {
    expect(splitTelegramMessage(`a${'😀'.repeat(3)}`, 3)).toEqual([
      'a😀',
      '😀',
      '😀',
    ]);
  });

  it('rejects an invalid chunk limit', () => {
    expect(() => splitTelegramMessage('text', 0)).toThrow(RangeError);
  });

  it('sends a safe message and logs no raw error when the handler throws', async () => {
    const { bot, sent, logs } = createBot({
      async handle() {
        throw new Error('raw provider failure with secret');
      },
    });

    let caught: unknown;
    try {
      await bot.handleUpdate(privateMessage('hello'));
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(BotError);
    await bot.errorHandler(caught as BotError);

    expect(sent).toEqual([{ chatId: 1001, text: TELEGRAM_SAFE_ERROR }]);
    expect(logs.join('\n')).toContain('telegram.bot_error');
    expect(logs.join('\n')).not.toContain('raw provider failure with secret');
  });

  it('summarizes Telegram errors without exposing messages or payloads', () => {
    const error = new GrammyError(
      'Call to sendMessage failed with 403: Forbidden: bot was blocked by the user',
      { ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' },
      'sendMessage',
      { chat_id: 1001, text: 'secret customer text' },
    );

    expect(summarizeTelegramError(error)).toEqual({
      errorName: 'GrammyError',
      method: 'sendMessage',
      errorCode: 403,
    });
  });
});
