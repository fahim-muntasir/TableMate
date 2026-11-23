import { createGoogleGenerativeAI } from '@ai-sdk/google';
import {
  ConfigError,
  loadConfig,
  type AppConfig,
} from './config/env.js';
import { createLogger } from './logging/logger.js';
import { createMenuService } from './services/menu.service.js';
import { createCartService } from './services/cart.service.js';
import { createOrderApprovalService } from './services/order-approval.service.js';
import { createOrderApprovalWorkflow } from './services/order-approval-workflow.js';
import { createOrderService } from './services/order.service.js';
import { createConversationSessionStore } from './session/conversation-session-store.js';
import { createCartTools, createMenuTools, createOrderTools } from './agent/tools/index.js';
import { createWaiterRunner } from './agent/runner.js';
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

  const menuService = createMenuService();
  const cartService = createCartService(menuService);
  const approvalService = createOrderApprovalService();
  const orderService = createOrderService({ cartService, menuService, approvalService });
  const approvalWorkflow = createOrderApprovalWorkflow({ orderService, approvalService });
  const sessionStore = createConversationSessionStore();
  const tools = {
    ...createMenuTools({ menuService, logger }),
    ...createCartTools({ cartService, logger }),
    ...createOrderTools({ orderService, logger }),
  };
  const google = createGoogleGenerativeAI({ apiKey: config.googleApiKey });
  const waiter = createWaiterRunner({
    tools,
    model: google(config.geminiModel),
    sessionStore,
    approvalWorkflow,
    logger,
  });

  logger.info('agent.ready', {
    agent: waiter.agent.id,
    toolCount: Object.keys(waiter.agent.tools).length,
  });

  const sessionId = sessionStore.createSession().sessionId;
  const abortController = new AbortController();
  const handleInterrupt = (): void => abortController.abort();
  process.once('SIGINT', handleInterrupt);
  try {
    await runRepl({
      runner: waiter,
      cartService,
      sessionId,
      input: process.stdin,
      output: process.stdout,
      signal: abortController.signal,
      logger,
    });
  } catch (error) {
    logger.error('app.cli_error', {
      errorName: error instanceof Error ? error.name : typeof error,
    });
    process.stderr.write('TableMate could not continue. Please restart the application.\n');
    return 1;
  } finally {
    process.off('SIGINT', handleInterrupt);
  }
  return 0;
}

void main().then((exitCode) => {
  process.exitCode = exitCode;
}).catch(() => {
  process.stderr.write('TableMate could not start because of an unexpected application error.\n');
  process.exitCode = 1;
});
