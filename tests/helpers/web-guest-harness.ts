import {
  createGuestCookieCodec,
  type GuestCookieCodec,
} from '../../src/http/guest-cookie.js';
import { createCartService, type CartService } from '../../src/services/cart.service.js';
import {
  createConversationHistoryService,
  type ConversationHistoryService,
} from '../../src/services/conversation-history.service.js';
import {
  createCustomerSessionService,
  type CustomerSessionService,
} from '../../src/services/customer-session.service.js';
import { createMenuService, type MenuService } from '../../src/services/menu.service.js';
import {
  createOrderApprovalService,
  type OrderApprovalAuthority,
} from '../../src/services/order-approval.service.js';
import {
  createOrderApprovalWorkflow,
  type OrderApprovalWorkflow,
} from '../../src/services/order-approval-workflow.js';
import { createOrderService, type OrderService } from '../../src/services/order.service.js';
import {
  createConversationSessionStore,
  type ConversationSessionStore,
} from '../../src/session/conversation-session-store.js';
import {
  createInMemoryCustomerRepository,
  createInMemorySessionRepository,
  type InMemoryCustomerRepository,
  type InMemorySessionRepository,
} from './in-memory-repositories.js';

/** Fixed secret for deterministic tests. It is never a production value. */
export const TEST_WEB_SESSION_SECRET =
  'tablemate-test-web-session-secret-0123456789abcdef';

export interface TestClock {
  now(): number;
  advance(milliseconds: number): void;
}

export interface WebGuestHarness {
  readonly service: CustomerSessionService;
  readonly cookie: GuestCookieCodec;
  readonly customerRepository: InMemoryCustomerRepository;
  readonly sessionRepository: InMemorySessionRepository;
  readonly sessionStore: ConversationSessionStore;
  readonly conversationHistory: ConversationHistoryService;
  readonly menuService: MenuService;
  readonly cartService: CartService;
  readonly approvalService: OrderApprovalAuthority;
  readonly orderService: OrderService;
  readonly approvalWorkflow: OrderApprovalWorkflow;
  readonly clock: TestClock;
}

export interface WebGuestHarnessOptions {
  readonly startTime?: number;
  readonly secureCookie?: boolean;
  readonly menuService?: MenuService;
}

/**
 * In-memory web guest graph: real service logic over deterministic repository
 * doubles and an injectable clock, with no database or provider call.
 */
export function createWebGuestHarness(
  options: WebGuestHarnessOptions = {},
): WebGuestHarness {
  let nowMs = options.startTime ?? Date.parse('2026-12-12T00:00:00.000Z');
  let nextId = 1;

  const clock: TestClock = {
    now: () => nowMs,
    advance(milliseconds) {
      nowMs += milliseconds;
    },
  };

  const nextUuid = (): string =>
    `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`;

  const menuService = options.menuService ?? createMenuService();
  const sessionRepository = createInMemorySessionRepository({
    now: () => new Date(nowMs),
  });
  const customerRepository = createInMemoryCustomerRepository();
  const sessionStore = createConversationSessionStore({
    repository: sessionRepository,
    createId: nextUuid,
  });
  const conversationHistory = createConversationHistoryService({ sessionStore });
  const cartService = createCartService(menuService);
  const approvalService = createOrderApprovalService({
    createId: nextUuid,
    now: () => new Date(nowMs),
  });
  const orderService = createOrderService({
    cartService,
    menuService,
    approvalService,
    createId: nextUuid,
    now: () => new Date(nowMs),
  });
  const approvalWorkflow = createOrderApprovalWorkflow({
    orderService,
    approvalService,
  });
  const service = createCustomerSessionService({
    customerRepository,
    sessionRepository,
    sessionStore,
    cartService,
  });
  const cookie = createGuestCookieCodec({
    secret: TEST_WEB_SESSION_SECRET,
    secure: options.secureCookie ?? false,
    now: clock.now,
  });

  return {
    service,
    cookie,
    customerRepository,
    sessionRepository,
    sessionStore,
    conversationHistory,
    menuService,
    cartService,
    approvalService,
    orderService,
    approvalWorkflow,
    clock,
  };
}
