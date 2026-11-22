import { ConfigError, loadConfig, parseEnv, type AppConfig } from './config/env.js';
import { createLogger } from './logging/logger.js';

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

function main(): number {
  const config = resolveConfig();
  if (config === undefined) {
    return 1;
  }

  const logger = createLogger({ level: config.logLevel });
  logger.info('app.start', {
    app: APP_NAME,
    nodeVersion: process.version,
    tracingEnabled: config.tracingEnabled,
    model: config.openAiModel ?? 'sdk-default',
  });

  process.stdout.write(
    'TableMate foundation ready. Configuration loaded; the interactive waiter is not implemented yet.\n',
  );
  return 0;
}

process.exitCode = main();
