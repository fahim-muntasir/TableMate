import { MAX_INPUT_LENGTH, type WaiterRunner } from '../agent/runner.js';
import type { Logger } from '../logging/logger.js';
import type { TelegramSessionRegistry } from './session-registry.js';

export const TELEGRAM_WELCOME = [
  'Welcome to TableMate Bistro.',
  'You are chatting with the TableMate Restaurant Waiter.',
  'Ask about the menu, recommendations, or your cart. Type /help for commands.',
].join('\n');

export const TELEGRAM_HELP = [
  'Available commands:',
  '  /start  Start or resume this conversation.',
  '  /help   Show this help.',
  '  /reset  Clear this conversation and start over.',
  'For order confirmation, reply exactly yes/y or no/n to the application prompt.',
].join('\n');

export const TELEGRAM_RESET =
  'Conversation reset. Your cart and chat history have been cleared.';

export const TELEGRAM_PRIVATE_ONLY =
  'TableMate only supports private chat conversations. Please message me directly.';

export const TELEGRAM_TEXT_ONLY = 'Please send a text message.';

export const TELEGRAM_EMPTY = 'Please send a message.';

export const TELEGRAM_TOO_LONG =
  'That message is too long. Please shorten it and try again.';

export const TELEGRAM_UNKNOWN_COMMAND =
  'Unknown command. Type /help to see available commands.';

export const TELEGRAM_SAFE_ERROR =
  'I could not process that request. Please try again.';

export interface TelegramIncomingMessage {
  readonly telegramUserId: number;
  readonly chatType: string;
  readonly text: string;
}

export interface TelegramMessageHandler {
  handle(message: TelegramIncomingMessage): Promise<string>;
}

export interface TelegramMessageHandlerOptions {
  readonly runner: Pick<WaiterRunner, 'runTurn'>;
  readonly sessionRegistry: TelegramSessionRegistry;
  readonly logger?: Logger | undefined;
}

function commandName(text: string): string | undefined {
  const first = text.trim().split(/\s+/, 1)[0];

  if (first === undefined || !first.startsWith('/')) {
    return undefined;
  }

  return first.slice(1).split('@', 1)[0]?.toLowerCase();
}

/**
 * Interface-independent Telegram message logic. It owns command handling and
 * per-user serialization; the grammY adapter only translates updates.
 */
export function createTelegramMessageHandler({
  runner,
  sessionRegistry,
  logger,
}: TelegramMessageHandlerOptions): TelegramMessageHandler {
  const queues = new Map<number, Promise<void>>();

  async function handleMessage(message: TelegramIncomingMessage): Promise<string> {
    if (message.chatType !== 'private') {
      return TELEGRAM_PRIVATE_ONLY;
    }

    const text = message.text.trim();
    if (text.length === 0) {
      return TELEGRAM_EMPTY;
    }
    if (text.length > MAX_INPUT_LENGTH) {
      return TELEGRAM_TOO_LONG;
    }

    try {
      const command = commandName(text);
      if (command === 'start') {
        await sessionRegistry.getSessionId(message.telegramUserId);
        logger?.info('telegram.command', { command });
        return TELEGRAM_WELCOME;
      }
      if (command === 'help') {
        logger?.info('telegram.command', { command });
        return TELEGRAM_HELP;
      }
      if (command === 'reset') {
        await sessionRegistry.reset(message.telegramUserId);
        logger?.info('telegram.command', { command });
        return TELEGRAM_RESET;
      }
      if (command !== undefined) {
        logger?.info('telegram.command', { command: 'unknown' });
        return TELEGRAM_UNKNOWN_COMMAND;
      }

      const sessionId = await sessionRegistry.getSessionId(message.telegramUserId);
      const result = await runner.runTurn(text, sessionId);
      logger?.info('telegram.turn', {
        ok: result.ok,
        code: result.ok ? undefined : result.code,
        inputLength: text.length,
      });
      return result.text;
    } catch (error) {
      logger?.error('telegram.turn_error', {
        errorName: error instanceof Error ? error.name : typeof error,
      });
      return TELEGRAM_SAFE_ERROR;
    }
  }

  function serialize(
    telegramUserId: number,
    task: () => Promise<string>,
  ): Promise<string> {
    const previous = queues.get(telegramUserId) ?? Promise.resolve();
    const result = previous.then(task, task);
    const tail = result.then(
      () => undefined,
      () => undefined,
    );
    queues.set(telegramUserId, tail);
    void tail.then(() => {
      if (queues.get(telegramUserId) === tail) {
        queues.delete(telegramUserId);
      }
    });
    return result;
  }

  return {
    handle(message) {
      return serialize(message.telegramUserId, () => handleMessage(message));
    },
  };
}
