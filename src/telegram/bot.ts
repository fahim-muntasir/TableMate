import { Api, Bot, GrammyError } from 'grammy';
import type { BotFullInfo } from 'grammy/types';
import type { Logger } from '../logging/logger.js';
import {
  TELEGRAM_SAFE_ERROR,
  TELEGRAM_TEXT_ONLY,
  type TelegramMessageHandler,
} from './message-handler.js';

export const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;

export interface TelegramErrorSummary {
  readonly errorName: string;
  readonly method: string | undefined;
  readonly errorCode: number | undefined;
}

/** Extracts log-safe Telegram error fields without messages or payloads. */
export function summarizeTelegramError(error: unknown): TelegramErrorSummary {
  const grammyError = error instanceof GrammyError ? error : undefined;

  return {
    errorName: error instanceof Error ? error.name : typeof error,
    method: grammyError?.method,
    errorCode: grammyError?.error_code,
  };
}

export interface TelegramBotOptions {
  readonly token: string;
  readonly handler: TelegramMessageHandler;
  readonly logger?: Logger | undefined;
  /** Supplying bot info lets tests and webhook hosts handle updates without getMe. */
  readonly botInfo?: BotFullInfo | undefined;
}

/** Splits long replies without exceeding Telegram's per-message limit. */
export function splitTelegramMessage(
  text: string,
  limit: number = TELEGRAM_MAX_MESSAGE_LENGTH,
): string[] {
  if (!Number.isSafeInteger(limit) || limit <= 0) {
    throw new RangeError('limit must be a positive safe integer.');
  }
  if (text.length <= limit) {
    return [text];
  }

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > limit) {
    const newline = remaining.lastIndexOf('\n', limit);
    const splitAt = avoidSurrogateSplit(
      remaining,
      newline > 0 ? newline : limit,
    );
    chunks.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(splitAt).replace(/^\n+/, '');
  }

  if (remaining.length > 0) {
    chunks.push(remaining);
  }

  return chunks;
}

/** Keeps a UTF-16 surrogate pair in one chunk instead of splitting an emoji. */
function avoidSurrogateSplit(text: string, index: number): number {
  if (index <= 1 || index >= text.length) {
    return index;
  }

  const before = text.charCodeAt(index - 1);
  const after = text.charCodeAt(index);
  const splitsPair =
    before >= 0xd800 &&
    before <= 0xdbff &&
    after >= 0xdc00 &&
    after <= 0xdfff;

  return splitsPair ? index - 1 : index;
}

async function sendText(api: Api, chatId: number, text: string): Promise<void> {
  for (const chunk of splitTelegramMessage(text)) {
    await api.sendMessage(chatId, chunk);
  }
}

/**
 * Thin grammY adapter. All conversation and business logic lives in the
 * message handler, so the same bot can later be driven by a webhook via
 * `bot.handleUpdate(update)`.
 */
export function createTelegramBot({
  token,
  handler,
  logger,
  botInfo,
}: TelegramBotOptions): Bot {
  const bot = new Bot(token, botInfo === undefined ? {} : { botInfo });

  bot.on('message', async (ctx) => {
    const message = ctx.update.message;
    const from = message?.from;

    if (message === undefined || from === undefined || from.is_bot) {
      return;
    }

    const chatId = message.chat.id;
    if (message.text === undefined) {
      await sendText(ctx.api, chatId, TELEGRAM_TEXT_ONLY);
      return;
    }

    const reply = await handler.handle({
      telegramUserId: from.id,
      chatType: message.chat.type,
      text: message.text,
    });
    await sendText(ctx.api, chatId, reply);
  });

  bot.catch(async (botError) => {
    logger?.error('telegram.bot_error', {
      ...summarizeTelegramError(botError.error),
    });

    const chatId = botError.ctx.update.message?.chat.id;
    if (chatId !== undefined) {
      await botError.ctx.api
        .sendMessage(chatId, TELEGRAM_SAFE_ERROR)
        .catch(() => undefined);
    }
  });

  return bot;
}
