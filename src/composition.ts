import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { AppConfig } from './config/env.js';
import { createDatabaseClient, type DatabaseClient } from './db/client.js';
import type { Logger } from './logging/logger.js';
import { createCustomerRepository } from './repositories/customer.repository.js';
import { createConversationSessionRepository } from './repositories/conversation-session.repository.js';
import { createMenuService } from './services/menu.service.js';
import { createCartService, type CartService } from './services/cart.service.js';
import { createCustomerSessionService, type CustomerSessionService } from './services/customer-session.service.js';
import { createOrderApprovalService } from './services/order-approval.service.js';
import { createOrderApprovalWorkflow } from './services/order-approval-workflow.js';
import { createOrderService } from './services/order.service.js';
import {
  createConversationSessionStore,
  type ConversationSessionStore,
} from './session/conversation-session-store.js';
import { createCartTools, createMenuTools, createOrderTools } from './agent/tools/index.js';
import { createWaiterRunner, type WaiterRunner } from './agent/runner.js';

export interface AppServices {
  readonly runner: WaiterRunner;
  readonly cartService: CartService;
  readonly sessionStore: ConversationSessionStore;
  readonly customerSessionService: CustomerSessionService;
  readonly database: DatabaseClient;
}

export interface CreateAppServicesOptions {
  readonly config: AppConfig;
  readonly logger: Logger;
}

/**
 * Wires the interface-independent application. Terminal and Telegram entry
 * points share this graph so business services and tools are never duplicated.
 */
export function createAppServices({
  config,
  logger,
}: CreateAppServicesOptions): AppServices {
  const database = createDatabaseClient(config.databaseUrl);
  const customerRepository = createCustomerRepository(database.prisma);
  const sessionRepository = createConversationSessionRepository(database.prisma);
  const menuService = createMenuService();
  const cartService = createCartService(menuService);
  const approvalService = createOrderApprovalService();
  const orderService = createOrderService({ cartService, menuService, approvalService });
  const approvalWorkflow = createOrderApprovalWorkflow({ orderService, approvalService });
  const sessionStore = createConversationSessionStore({ repository: sessionRepository });
  const customerSessionService = createCustomerSessionService({
    customerRepository,
    sessionRepository,
    sessionStore,
    cartService,
  });
  const tools = {
    ...createMenuTools({ menuService, logger }),
    ...createCartTools({ cartService, logger }),
    ...createOrderTools({ orderService, logger }),
  };
  const google = createGoogleGenerativeAI({ apiKey: config.googleApiKey });
  const runner = createWaiterRunner({
    tools,
    model: google(config.geminiModel),
    sessionStore,
    approvalWorkflow,
    logger,
  });

  return { runner, cartService, sessionStore, customerSessionService, database };
}
