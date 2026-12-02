import {
  ConfigError,
  loadConfig,
  requireTelegramBotToken,
  type AppConfig,
} from '../config/env.js';
import { createAppServices } from '../composition.js';
import { createLogger } from '../logging/logger.js';
import { createTelegramBot } from './bot.js';
import { createTelegramMessageHandler } from './message-handler.js';
import { createTelegramSessionRegistry } from './session-registry.js';

const APP_NAME = 'tablemate-telegram';

function reportConfigError(error: ConfigError): void {
  process.stderr.write(`${error.message}\n`);
  process.stderr.write(
    'Copy .env.example to .env and fill in the required values.\n',
  );
}

async function main(): Promise<number> {
  let config: AppConfig;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      reportConfigError(error);
      return 1;
    }

    process.stderr.write(
      'TableMate could not start because of an unexpected configuration error.\n',
    );
    return 1;
  }

  let token: string;
  try {
    token = requireTelegramBotToken(config);
  } catch (error) {
    if (error instanceof ConfigError) {
      reportConfigError(error);
      return 1;
    }

    process.stderr.write(
      'TableMate could not start because of an unexpected configuration error.\n',
    );
    return 1;
  }

  const logger = createLogger({ level: config.logLevel });
  const { runner, customerSessionService, database } = createAppServices({
    config,
    logger,
  });
  const sessionRegistry = createTelegramSessionRegistry({ customerSessionService });
  const handler = createTelegramMessageHandler({ runner, sessionRegistry, logger });
  const bot = createTelegramBot({ token, handler, logger });

  try {
    await database.connect();
  } catch (error) {
    logger.error('telegram.database_error', {
      errorName: error instanceof Error ? error.name : typeof error,
    });
    process.stderr.write(
      'TableMate Telegram bot could not connect to its database. Check DATABASE_URL and try again.\n',
    );
    await database.disconnect().catch(() => undefined);
    return 1;
  }

  let stopping = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    logger.info('telegram.stop', { signal });
    try {
      await bot.stop();
    } catch (error) {
      logger.error('telegram.stop_error', {
        errorName: error instanceof Error ? error.name : typeof error,
      });
    }
    try {
      await database.disconnect();
    } catch (error) {
      logger.error('telegram.database_disconnect_error', {
        errorName: error instanceof Error ? error.name : typeof error,
      });
    }
  };
  const handleSigint = (): void => {
    void shutdown('SIGINT');
  };
  const handleSigterm = (): void => {
    void shutdown('SIGTERM');
  };

  process.once('SIGINT', handleSigint);
  process.once('SIGTERM', handleSigterm);
  logger.info('telegram.start', {
    app: APP_NAME,
    model: config.geminiModel,
    agent: runner.agent.id,
    toolCount: Object.keys(runner.agent.tools).length,
  });

  try {
    await bot.start({ allowed_updates: ['message'] as const });
  } catch (error) {
    logger.error('telegram.start_error', {
      errorName: error instanceof Error ? error.name : typeof error,
    });
    process.stderr.write(
      'TableMate Telegram bot could not start. Check the bot token and network connection.\n',
    );
    return 1;
  } finally {
    process.off('SIGINT', handleSigint);
    process.off('SIGTERM', handleSigterm);
    try {
      await database.disconnect();
    } catch (error) {
      logger.error('telegram.database_disconnect_error', {
        errorName: error instanceof Error ? error.name : typeof error,
      });
    }
  }

  return 0;
}

void main()
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch(() => {
    process.stderr.write(
      'TableMate Telegram bot could not start because of an unexpected application error.\n',
    );
    process.exitCode = 1;
  });
