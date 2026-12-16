import {
  ConfigError,
  loadConfig,
  requireWebOrigin,
  requireWebSessionSecret,
  type AppConfig,
} from '../config/env.js';
import { createAppServices } from '../composition.js';
import { createLogger } from '../logging/logger.js';
import { createGuestCookieCodec } from './guest-cookie.js';
import { createHttpServer } from './server.js';

const APP_NAME = 'tablemate-api';

interface ApiConfig {
  readonly config: AppConfig;
  readonly webSessionSecret: string;
  readonly webOrigin: string;
}

function resolveConfig(): ApiConfig | undefined {
  try {
    const config = loadConfig();
    return {
      config,
      webSessionSecret: requireWebSessionSecret(config),
      webOrigin: requireWebOrigin(config),
    };
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.stderr.write(
        'Copy .env.example to .env and fill in the required values.\n',
      );
      return undefined;
    }

    process.stderr.write(
      'TableMate API could not start because of an unexpected configuration error.\n',
    );
    return undefined;
  }
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

async function main(): Promise<number> {
  const resolved = resolveConfig();
  if (resolved === undefined) {
    return 1;
  }

  const { config, webSessionSecret, webOrigin } = resolved;
  const logger = createLogger({ level: config.logLevel });
  logger.info('app.start', {
    app: APP_NAME,
    nodeVersion: process.version,
    model: config.geminiModel,
  });

  const {
    runner,
    menuService,
    restaurantReader,
    customerSessionService,
    conversationHistory,
    cartService,
    orderReader,
    pendingOrderReader,
    database,
  } = createAppServices({
    config,
    logger,
  });

  try {
    await database.connect();
  } catch (error) {
    logger.error('app.database_error', { errorName: errorName(error) });
    process.stderr.write(
      'TableMate API could not connect to its database. Check DATABASE_URL and try again.\n',
    );
    await database.disconnect().catch(() => undefined);
    return 1;
  }

  const app = createHttpServer({
    menuService,
    restaurantReader,
    webGuestSessions: customerSessionService,
    guestCookie: createGuestCookieCodec({
      secret: webSessionSecret,
      secure: config.isProduction,
    }),
    runner,
    conversationHistory,
    cartService,
    orderReader,
    pendingOrderReader,
    restaurantId: config.restaurantId,
    trustedOrigin: webOrigin,
    logger,
  });

  try {
    await app.listen({ host: '127.0.0.1', port: config.apiPort });
  } catch (error) {
    logger.error('http.listen_error', { errorName: errorName(error) });
    process.stderr.write(
      'TableMate API could not start its HTTP listener. Check API_PORT and try again.\n',
    );
    await app.close().catch(() => undefined);
    await database.disconnect().catch(() => undefined);
    return 1;
  }

  logger.info('http.ready', { host: '127.0.0.1', port: config.apiPort });

  let closing = false;
  async function shutdown(signal: string): Promise<void> {
    if (closing) {
      return;
    }
    closing = true;
    logger.info('app.shutdown', { signal });

    try {
      await app.close();
    } catch (error) {
      logger.error('http.close_error', { errorName: errorName(error) });
    }

    try {
      await database.disconnect();
    } catch (error) {
      logger.error('app.database_disconnect_error', {
        errorName: errorName(error),
      });
    }
  }

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  return 0;
}

void main()
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch(() => {
    process.stderr.write(
      'TableMate API could not start because of an unexpected application error.\n',
    );
    process.exitCode = 1;
  });
