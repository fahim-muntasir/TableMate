import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { AppConfig } from './config/env.js';
import { createDatabaseClient, type DatabaseClient } from './db/client.js';
import type { Logger } from './logging/logger.js';
import { createCustomerRepository } from './repositories/customer.repository.js';
import { createConversationSessionRepository } from './repositories/conversation-session.repository.js';
import { createKnowledgeIngestionRepository } from './repositories/knowledge-ingestion.repository.js';
import { createKnowledgeRetrievalRepository } from './repositories/knowledge-retrieval.repository.js';
import { createKnowledgeRepository } from './repositories/knowledge.repository.js';
import { createRestaurantRepository } from './repositories/restaurant.repository.js';
import { createMenuService, type MenuService } from './services/menu.service.js';
import { createCartService, type CartService } from './services/cart.service.js';
import {
  createConversationHistoryService,
  type ConversationHistoryService,
} from './services/conversation-history.service.js';
import { createCustomerSessionService, type CustomerSessionService } from './services/customer-session.service.js';
import { createKnowledgeIngestionService } from './services/knowledge-ingestion.service.js';
import {
  createKnowledgeRetrievalService,
  type KnowledgeRetrievalService,
} from './services/knowledge-retrieval.service.js';
import { createKnowledgeService } from './services/knowledge.service.js';
import { createOrderApprovalService } from './services/order-approval.service.js';
import {
  createOrderApprovalWorkflow,
  type OrderApprovalWorkflow,
} from './services/order-approval-workflow.js';
import { createOrderService, type OrderService } from './services/order.service.js';
import { createPresentationService } from './services/presentation.service.js';
import {
  createRestaurantService,
  type RestaurantService,
} from './services/restaurant.service.js';
import {
  createConversationSessionStore,
  type ConversationSessionStore,
} from './session/conversation-session-store.js';
import {
  createCartTools,
  createKnowledgeTools,
  createMenuTools,
  createOrderTools,
  createPresentationTools,
} from './agent/tools/index.js';
import { createWaiterRunner, type WaiterRunner } from './agent/runner.js';
import { createGeminiEmbeddingService } from './embeddings/gemini-embedding.js';
import type { KnowledgeIngestionService } from './services/knowledge-ingestion.service.js';
import type { KnowledgeService } from './services/knowledge.service.js';

export interface AppServices {
  readonly runner: WaiterRunner;
  readonly cartService: CartService;
  readonly sessionStore: ConversationSessionStore;
  readonly conversationHistory: ConversationHistoryService;
  readonly customerSessionService: CustomerSessionService;
  readonly menuService: MenuService;
  /**
   * Read-only order access for the HTTP adapter. Order creation, validation,
   * cancellation, and confirmation stay inside the runner and services.
   */
  readonly orderReader: Pick<OrderService, 'getOrder'>;
  readonly pendingOrderReader: Pick<OrderApprovalWorkflow, 'getPendingOrder'>;
  /**
   * Read-only restaurant access for the HTTP adapter. Management mutations stay
   * out of the customer-facing graph.
   */
  readonly restaurantReader: Pick<RestaurantService, 'getProfile'>;
  readonly database: DatabaseClient;
}

export interface CreateAppServicesOptions {
  readonly config: AppConfig;
  readonly logger: Logger;
}

/**
 * Query embeddings use the same provider and configuration as ingestion. The
 * provider is lazy, so constructing it does not make a network call.
 */
function createQueryEmbeddingService(config: AppConfig) {
  const google = createGoogleGenerativeAI({ apiKey: config.googleApiKey });
  return createGeminiEmbeddingService({
    model: google.embedding(config.embeddingModel),
    modelId: config.embeddingModel,
    maxRetries: config.embeddingMaxRetries,
    timeoutMs: config.embeddingTimeoutMs,
  });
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
  const restaurantRepository = createRestaurantRepository(database.prisma);
  const restaurantService = createRestaurantService({
    repository: restaurantRepository,
  });
  const menuService = createMenuService();
  const cartService = createCartService(menuService);
  const approvalService = createOrderApprovalService();
  const orderService = createOrderService({ cartService, menuService, approvalService });
  const approvalWorkflow = createOrderApprovalWorkflow({ orderService, approvalService });
  const sessionStore = createConversationSessionStore({ repository: sessionRepository });
  const conversationHistory = createConversationHistoryService({ sessionStore });
  const customerSessionService = createCustomerSessionService({
    customerRepository,
    sessionRepository,
    sessionStore,
    cartService,
  });
  const retrievalService = createKnowledgeRetrievalService({
    restaurantRepository,
    knowledgeRepository: createKnowledgeRepository(database.prisma),
    retrievalRepository: createKnowledgeRetrievalRepository(database.prisma),
    queryEmbeddingService: createQueryEmbeddingService(config),
    logger,
  });
  const presentationService = createPresentationService();
  const tools = {
    ...createMenuTools({ menuService, logger }),
    ...createCartTools({ cartService, logger }),
    ...createOrderTools({ orderService, logger }),
    ...createKnowledgeTools({
      retrievalService,
      restaurantId: config.restaurantId,
      logger,
    }),
    ...createPresentationTools({ presentationService, logger }),
  };
  const google = createGoogleGenerativeAI({ apiKey: config.googleApiKey });
  const runner = createWaiterRunner({
    tools,
    model: google(config.geminiModel),
    sessionStore,
    approvalWorkflow,
    presentationService,
    logger,
  });

  return {
    runner,
    cartService,
    sessionStore,
    conversationHistory,
    customerSessionService,
    menuService,
    orderReader: {
      getOrder: (sessionId: string, orderId: string) =>
        orderService.getOrder(sessionId, orderId),
    },
    pendingOrderReader: {
      getPendingOrder: (sessionId: string) =>
        approvalWorkflow.getPendingOrder(sessionId),
    },
    restaurantReader: {
      getProfile: (restaurantId: string) =>
        restaurantService.getProfile(restaurantId),
    },
    database,
  };
}

export interface KnowledgeIngestionServices {
  readonly database: DatabaseClient;
  readonly knowledgeService: KnowledgeService;
  readonly ingestionService: KnowledgeIngestionService;
}

export interface CreateKnowledgeIngestionServicesOptions {
  readonly config: AppConfig;
  readonly logger: Logger;
}

/**
 * Wires the management-plane ingestion graph. It stays separate from the
 * customer app so chat and Telegram never construct an embedding provider and
 * never gain knowledge access.
 */
export function createKnowledgeIngestionServices({
  config,
  logger,
}: CreateKnowledgeIngestionServicesOptions): KnowledgeIngestionServices {
  const database = createDatabaseClient(config.databaseUrl);
  const google = createGoogleGenerativeAI({ apiKey: config.googleApiKey });
  const restaurantRepository = createRestaurantRepository(database.prisma);
  const knowledgeRepository = createKnowledgeRepository(database.prisma);

  const embeddingService = createGeminiEmbeddingService({
    model: google.embedding(config.embeddingModel),
    modelId: config.embeddingModel,
    maxRetries: config.embeddingMaxRetries,
    timeoutMs: config.embeddingTimeoutMs,
  });
  const ingestionService = createKnowledgeIngestionService({
    knowledgeRepository,
    ingestionRepository: createKnowledgeIngestionRepository(database.prisma),
    embeddingService,
    logger,
  });
  const knowledgeService = createKnowledgeService({
    restaurantRepository,
    knowledgeRepository,
  });

  return { database, knowledgeService, ingestionService };
}

export interface KnowledgeRetrievalServices {
  readonly database: DatabaseClient;
  readonly retrievalService: KnowledgeRetrievalService;
}

/**
 * Wires the management-plane retrieval graph. Like ingestion, it is separate
 * from the customer app: no agent, tool, CLI, or Telegram entry point uses it
 * in this milestone, and the query embedding provider is constructed here.
 */
export function createKnowledgeRetrievalServices({
  config,
  logger,
}: CreateKnowledgeIngestionServicesOptions): KnowledgeRetrievalServices {
  const database = createDatabaseClient(config.databaseUrl);
  const retrievalService = createKnowledgeRetrievalService({
    restaurantRepository: createRestaurantRepository(database.prisma),
    knowledgeRepository: createKnowledgeRepository(database.prisma),
    retrievalRepository: createKnowledgeRetrievalRepository(database.prisma),
    queryEmbeddingService: createQueryEmbeddingService(config),
    logger,
  });

  return { database, retrievalService };
}
