import {
  ConfigError,
  loadConfig,
  type AppConfig,
} from './config/env.js';
import { createAppServices } from './composition.js';
import { DatabaseError } from './db/errors.js';
import { createLogger } from './logging/logger.js';
import { runRepl } from './cli/repl.js';

const APP_NAME = 'tablemate';

function resolveConfig(): AppConfig | undefined {
  try {
    return loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.stderr.write(
        'Copy .env.example to .env and fill in the required values.\n',
      );
      return undefined;
    }

    process.stderr.write(
      'TableMate could not start because of an unexpected configuration error.\n',
    );
    return undefined;
  }
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

async function main(): Promise<number> {
  const config = resolveConfig();
  if (config === undefined) {
    return 1;
  }

  const logger = createLogger({ level: config.logLevel });
  logger.info('app.start', {
    app: APP_NAME,
    nodeVersion: process.version,
    model: config.geminiModel,
  });

  const { runner, cartService, sessionStore, database } = createAppServices({
    config,
    logger,
  });

  try {
    await database.connect();
  } catch (error) {
    logger.error('app.database_error', { errorName: errorName(error) });
    process.stderr.write(
      'TableMate could not connect to its database. Check DATABASE_URL and try again.\n',
    );
    await database.disconnect().catch(() => undefined);
    return 1;
  }

  logger.info('agent.ready', {
    agent: runner.agent.id,
    toolCount: Object.keys(runner.agent.tools).length,
  });

  const abortController = new AbortController();
  const handleInterrupt = (): void => abortController.abort();
  process.once('SIGINT', handleInterrupt);
  try {
    const sessionId = (await sessionStore.createSession()).sessionId;
    await runRepl({
      runner,
      cartService,
      sessionId,
      input: process.stdin,
      output: process.stdout,
      signal: abortController.signal,
      logger,
    });
  } catch (error) {
    logger.error('app.cli_error', { errorName: errorName(error) });
    if (error instanceof DatabaseError) {
      process.stderr.write(
        'TableMate lost its database connection. Please restart the application.\n',
      );
    } else {
      process.stderr.write(
        'TableMate could not continue. Please restart the application.\n',
      );
    }
    return 1;
  } finally {
    process.off('SIGINT', handleInterrupt);
    try {
      await database.disconnect();
    } catch (error) {
      logger.error('app.database_disconnect_error', {
        errorName: errorName(error),
      });
    }
  }
  return 0;
}

void main().then((exitCode) => {
  process.exitCode = exitCode;
}).catch(() => {
  process.stderr.write('TableMate could not start because of an unexpected application error.\n');
  process.exitCode = 1;
});
