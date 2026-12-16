import type { FastifyInstance } from 'fastify';
import type { HttpAdmissionOptions } from '../../src/http/server.js';
import { createHttpServer } from '../../src/http/server.js';
import { createLogger } from '../../src/logging/logger.js';
import type { CartRouteService } from '../../src/http/cart-routes.js';
import type { GuestCookieCodec } from '../../src/http/guest-cookie.js';
import type { TurnRunner } from '../../src/http/message-routes.js';
import type {
  OrderRouteService,
  PendingOrderReader,
} from '../../src/http/order-routes.js';
import type { RateLimitPolicy } from '../../src/http/rate-limit-policy.js';
import type { WebGuestSessionService } from '../../src/http/session-routes.js';
import type { RestaurantProfileFields } from '../../src/domain/knowledge.js';
import type { ConversationHistoryService } from '../../src/services/conversation-history.service.js';
import { createMenuService, type MenuService } from '../../src/services/menu.service.js';
import {
  createRestaurantService,
  type RestaurantService,
} from '../../src/services/restaurant.service.js';
import { createInMemoryRestaurantRepository } from './in-memory-knowledge-repositories.js';
import {
  createWebGuestHarness,
  type WebGuestHarness,
} from './web-guest-harness.js';

export const TEST_RESTAURANT_ID = 'tablemate_bistro';

/** Default origin used by same-origin test requests. */
export const TEST_WEB_ORIGIN = 'http://localhost:3000';

/**
 * Existing suites are not about admission control, so the default budgets are
 * effectively unlimited. Admission tests pass their own tiny policy.
 */
const LOOSE_LIMIT = { capacity: 1_000_000, windowMs: 60_000 };
export const TEST_RATE_LIMIT_POLICY: RateLimitPolicy = {
  chatGuest: LOOSE_LIMIT,
  chatIp: LOOSE_LIMIT,
  mutationGuest: LOOSE_LIMIT,
  mutationIp: LOOSE_LIMIT,
  sessionCreateIp: LOOSE_LIMIT,
  readGuest: LOOSE_LIMIT,
  readIp: LOOSE_LIMIT,
};

export const TEST_RESTAURANT_PROFILE: RestaurantProfileFields = {
  name: 'TableMate Bistro',
  description:
    'A neighbourhood bistro serving Bangladeshi comfort food and continental favourites.',
  introduction:
    'TableMate Bistro opened in 2019 in Dhanmondi and seats 40 guests.',
  addressLine1: 'House 12, Road 7',
  addressLine2: 'Dhanmondi',
  city: 'Dhaka',
  postalCode: '1205',
  country: 'Bangladesh',
  phone: '+880 2 5550 1234',
  email: 'hello@tablematebistro.example',
  website: 'https://tablematebistro.example',
  timezone: 'Asia/Dhaka',
  openingHours: [
    { day: 'monday', opens: '09:00', closes: '22:00' },
    { day: 'saturday', opens: '10:00', closes: '23:00' },
  ],
  generalInfo: 'Family-friendly dining room.',
};

export interface TestHttpAppOptions {
  readonly menuService?: MenuService;
  readonly restaurantReader?: Pick<RestaurantService, 'getProfile'>;
  readonly restaurantId?: string;
  readonly seedRestaurant?: boolean;
  readonly harness?: WebGuestHarness;
  readonly webGuestSessions?: WebGuestSessionService;
  readonly guestCookie?: GuestCookieCodec;
  readonly runner?: TurnRunner;
  readonly conversationHistory?: ConversationHistoryService;
  readonly cartService?: CartRouteService;
  readonly orderReader?: OrderRouteService;
  readonly pendingOrderReader?: PendingOrderReader;
  readonly trustedOrigin?: string;
  readonly now?: () => number;
  readonly rateLimits?: RateLimitPolicy;
  readonly turnAdmission?: HttpAdmissionOptions['turnAdmission'];
}

export interface TestHttpApp {
  readonly app: FastifyInstance;
  readonly logs: readonly string[];
  close(): Promise<void>;
}

/**
 * Builds the HTTP adapter with injected in-memory services and no provider or
 * database connection. Requests use Fastify's in-process `inject`.
 */
export async function createTestHttpApp(
  options: TestHttpAppOptions = {},
): Promise<TestHttpApp> {
  const logs: string[] = [];
  const logger = createLogger({
    level: 'error',
    write: (line) => {
      logs.push(line);
    },
  });

  const menuService = options.menuService ?? createMenuService();
  const fallbackHarness =
    options.harness ?? createWebGuestHarness({ menuService });
  let restaurantReader = options.restaurantReader;

  if (restaurantReader === undefined) {
    const repository = createInMemoryRestaurantRepository();
    const restaurantService = createRestaurantService({ repository });

    if (options.seedRestaurant !== false) {
      await restaurantService.createRestaurant({
        id: TEST_RESTAURANT_ID,
        profile: TEST_RESTAURANT_PROFILE,
      });
    }

    restaurantReader = {
      getProfile: (restaurantId: string) =>
        restaurantService.getProfile(restaurantId),
    };
  }

  const admission: HttpAdmissionOptions = {
    rateLimits: options.rateLimits ?? TEST_RATE_LIMIT_POLICY,
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.turnAdmission === undefined
      ? {}
      : { turnAdmission: options.turnAdmission }),
  };

  const app = createHttpServer({
    menuService,
    restaurantReader,
    webGuestSessions: options.webGuestSessions ?? fallbackHarness.service,
    guestCookie: options.guestCookie ?? fallbackHarness.cookie,
    runner: options.runner ?? {
      runTurn: async () => ({ ok: true, text: 'Test reply.' }),
    },
    conversationHistory:
      options.conversationHistory ?? fallbackHarness.conversationHistory,
    cartService: options.cartService ?? fallbackHarness.cartService,
    orderReader: options.orderReader ?? fallbackHarness.orderService,
    pendingOrderReader:
      options.pendingOrderReader ?? fallbackHarness.approvalWorkflow,
    restaurantId: options.restaurantId ?? TEST_RESTAURANT_ID,
    trustedOrigin: options.trustedOrigin ?? TEST_WEB_ORIGIN,
    admission,
    logger,
  });

  return {
    app,
    logs,
    close: () => app.close(),
  };
}
