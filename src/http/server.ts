import {
  healthDataSchema,
  menuItemDtoSchema,
  menuItemParamsSchema,
  menuListDataSchema,
  restaurantDataSchema,
  type MenuItemDto,
  type RestaurantData,
} from '@tablemate/contracts';
import { fastify, type FastifyInstance, type FastifyRequest } from 'fastify';
import { DomainError } from '../domain/errors.js';
import type { MenuItem } from '../domain/types.js';
import type { Logger } from '../logging/logger.js';
import type { ConversationHistoryService } from '../services/conversation-history.service.js';
import type { MenuService } from '../services/menu.service.js';
import type {
  RestaurantProfile,
  RestaurantService,
} from '../services/restaurant.service.js';
import { registerCartRoutes, type CartRouteService } from './cart-routes.js';
import type { ChatQueueLimits } from './chat-queue.js';
import { envelope } from './envelope.js';
import {
  notFoundError,
  originRejectedError,
  rateLimitedError,
  toHttpError,
} from './errors.js';
import type { GuestCookieCodec } from './guest-cookie.js';
import {
  registerMessageRoutes,
  type TurnRunner,
} from './message-routes.js';
import { checkRequestOrigin, readSingleHeader } from './origin-guard.js';
import {
  registerOrderRoutes,
  type OrderRouteService,
  type PendingOrderReader,
} from './order-routes.js';
import {
  DEFAULT_RATE_LIMIT_POLICY,
  normalizePeerAddress,
  rateLimitKey,
  resolveRateLimitRules,
  type RateLimitPolicy,
} from './rate-limit-policy.js';
import { createTokenBucketStore } from './rate-limiter.js';
import { registerSessionRoutes, type WebGuestSessionService } from './session-routes.js';

const SERVICE_NAME = 'tablemate-api';

export interface HttpAdmissionOptions {
  /** Injectable clock so limit and queue tests stay deterministic. */
  readonly now?: () => number;
  /** Replaces the approved defaults; used only by tests today. */
  readonly rateLimits?: RateLimitPolicy;
  /** Chat admission overrides; used only by tests today. */
  readonly turnAdmission?: {
    readonly limits?: Partial<ChatQueueLimits>;
    readonly now?: () => number;
  };
}

export interface HttpDependencies {
  readonly menuService: MenuService;
  readonly restaurantReader: Pick<RestaurantService, 'getProfile'>;
  readonly webGuestSessions: WebGuestSessionService;
  readonly guestCookie: GuestCookieCodec;
  readonly runner: TurnRunner;
  readonly conversationHistory: ConversationHistoryService;
  readonly cartService: CartRouteService;
  readonly orderReader: OrderRouteService;
  readonly pendingOrderReader: PendingOrderReader;
  /** Trusted tenant from configuration; never read from a request. */
  readonly restaurantId: string;
  /** Exact browser origin from configuration; state-changing requests must match. */
  readonly trustedOrigin: string;
  /** Test seams for the in-process admission controls. */
  readonly admission?: HttpAdmissionOptions;
  readonly logger: Logger;
}

/**
 * Projects the internal menu record onto the public DTO. Stock counts stay
 * server-side; customers only see availability.
 */
function toMenuItemDto(item: MenuItem): MenuItemDto {
  return {
    id: item.id,
    name: item.name,
    description: item.description,
    category: item.category,
    priceCents: item.priceCents,
    currency: item.currency,
    isAvailable: item.isAvailable,
    isVegetarian: item.isVegetarian,
    isSpicy: item.isSpicy,
    ingredients: [...item.ingredients],
    dietaryTags: [...item.dietaryTags],
    allergens: [...item.allergens],
    preferenceTags: [...item.preferenceTags],
  };
}

/**
 * Projects the persisted profile onto the public DTO. The wire `id` is the
 * restaurant slug, never the internal profile row ID or timestamps.
 */
function toRestaurantData(profile: RestaurantProfile): RestaurantData {
  return {
    id: profile.restaurantId,
    name: profile.name,
    description: profile.description,
    introduction: profile.introduction,
    addressLine1: profile.addressLine1,
    addressLine2: profile.addressLine2,
    city: profile.city,
    postalCode: profile.postalCode,
    country: profile.country,
    phone: profile.phone,
    email: profile.email,
    website: profile.website,
    timezone: profile.timezone,
    openingHours:
      profile.openingHours === null
        ? null
        : profile.openingHours.map((entry) => ({ ...entry })),
    generalInfo: profile.generalInfo,
  };
}

/**
 * Route labels are taken from the matched route pattern, never from the raw
 * request target, so a hostile path cannot inject arbitrary text into a log.
 */
function routeLabel(request: FastifyRequest): string {
  const route = request.routeOptions.url;
  return typeof route === 'string' && route.length > 0 ? route : 'unmatched';
}

/** The path without its query string, used only for local classification. */
function requestPath(request: FastifyRequest): string {
  const queryIndex = request.url.indexOf('?');
  return queryIndex === -1 ? request.url : request.url.slice(0, queryIndex);
}

/**
 * Builds the HTTP adapter. Routes only translate between HTTP and existing
 * services; no business rule or persistence access lives here.
 */
export function createHttpServer(deps: HttpDependencies): FastifyInstance {
  const app = fastify({
    logger: false,
    bodyLimit: 16 * 1024,
    // Bound how long a client may take to send the whole request. Handler
    // duration stays uncapped because one chat turn may wait on several model
    // and tool steps. `connectionTimeout` is deliberately left at its default:
    // Fastify maps it to `server.setTimeout`, a socket-inactivity timer that
    // also fires while a slow handler is still working, which would truncate a
    // long turn. Idle keep-alive sockets stay bounded by `keepAliveTimeout`.
    requestTimeout: 120_000,
  });

  const admission = deps.admission ?? {};
  const rateLimits = admission.rateLimits ?? DEFAULT_RATE_LIMIT_POLICY;
  const buckets = createTokenBucketStore(
    admission.now === undefined ? {} : { now: admission.now },
  );

  /**
   * Every API response may depend on the guest cookie. Private cache directives
   * keep an intermediary from replaying one guest's cart, history, or order to
   * another; `nosniff` keeps a browser from reinterpreting a JSON body.
   */
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.url.startsWith('/api/')) {
      reply.header('cache-control', 'no-store');
      reply.header('vary', 'cookie');
      reply.header('x-content-type-options', 'nosniff');
    }

    return payload;
  });

  /**
   * Two admission checks run before any body parsing: the request must prove it
   * came from the customer web origin, then it must have budget left. The client
   * IP is the socket peer only. `trustProxy` stays disabled and no forwarding
   * header is read, because a client can supply `X-Forwarded-For` itself.
   */
  app.addHook('onRequest', async (request) => {
    const path = requestPath(request);
    if (!path.startsWith('/api/')) {
      return;
    }

    const decision = checkRequestOrigin({
      method: request.method,
      origin: readSingleHeader(request.headers.origin),
      secFetchSite: readSingleHeader(request.headers['sec-fetch-site']),
      trustedOrigin: deps.trustedOrigin,
    });

    if (!decision.allowed) {
      deps.logger.warn('http.origin_rejected', {
        method: request.method,
        route: routeLabel(request),
        reason: decision.reason,
      });
      throw originRejectedError();
    }

    const rules = resolveRateLimitRules(request.method, path, rateLimits);
    if (rules.length === 0) {
      return;
    }

    const guestId = deps.guestCookie.read(request.headers.cookie);
    const peer = normalizePeerAddress(request.ip);
    let retryAfterSeconds = 0;
    let exceededLimit = 'unknown';

    for (const rule of rules) {
      const identity = rule.scope === 'guest' ? guestId : peer;
      if (identity === null) {
        // No verified guest cookie means guest-scoped budgets cannot apply.
        continue;
      }

      const result = buckets.consume(rateLimitKey(rule, identity), rule.limit);
      if (!result.allowed) {
        retryAfterSeconds = Math.max(retryAfterSeconds, result.retryAfterSeconds);
        if (exceededLimit === 'unknown') {
          exceededLimit = rule.name;
        }
      }
    }

    if (retryAfterSeconds > 0) {
      deps.logger.warn('http.rate_limited', {
        method: request.method,
        route: routeLabel(request),
        limit: exceededLimit,
        retryAfterSeconds,
      });
      throw rateLimitedError(retryAfterSeconds);
    }
  });

  app.get('/health', async () =>
    envelope(
      healthDataSchema.parse({ status: 'ok', service: SERVICE_NAME }),
    ),
  );

  app.get('/api/v1/restaurant', async () => {
    const profile = await deps.restaurantReader.getProfile(deps.restaurantId);

    return envelope(restaurantDataSchema.parse(toRestaurantData(profile)));
  });

  app.get('/api/v1/menu', async () => {
    const result = deps.menuService.listMenu();

    return envelope(
      menuListDataSchema.parse({
        items: result.items.map(toMenuItemDto),
        count: result.count,
        truncated: result.truncated,
      }),
    );
  });

  app.get<{ Params: { itemId: string } }>(
    '/api/v1/menu/:itemId',
    async (request) => {
      const params = menuItemParamsSchema.safeParse(request.params);

      if (!params.success) {
        throw new DomainError('VALIDATION_ERROR');
      }

      const item = deps.menuService.getMenuItem(params.data.itemId);

      return envelope(menuItemDtoSchema.parse(toMenuItemDto(item)));
    },
  );

  registerSessionRoutes(app, {
    webGuestSessions: deps.webGuestSessions,
    guestCookie: deps.guestCookie,
  });

  registerMessageRoutes(app, {
    webGuestSessions: deps.webGuestSessions,
    guestCookie: deps.guestCookie,
    runner: deps.runner,
    conversationHistory: deps.conversationHistory,
    ...(admission.turnAdmission === undefined
      ? {}
      : { turnAdmission: admission.turnAdmission }),
  });

  registerCartRoutes(app, {
    webGuestSessions: deps.webGuestSessions,
    guestCookie: deps.guestCookie,
    cartService: deps.cartService,
  });

  registerOrderRoutes(app, {
    webGuestSessions: deps.webGuestSessions,
    guestCookie: deps.guestCookie,
    orderReader: deps.orderReader,
    pendingOrderReader: deps.pendingOrderReader,
  });

  app.setNotFoundHandler((_request, reply) => {
    const mapped = notFoundError();

    return reply
      .status(mapped.statusCode)
      .send({ ok: false, error: mapped.error });
  });

  app.setErrorHandler((error, request, reply) => {
    const mapped = toHttpError(error);

    // Log only routing metadata and the error type. Request parameters,
    // provider payloads, SQL, and stack traces stay out of the log. Client
    // errors are warnings so a rate-limit storm cannot flood the error log.
    const fields = {
      method: request.method,
      route: request.routeOptions.url ?? 'unknown',
      errorName: error instanceof Error ? error.name : typeof error,
      statusCode: mapped.statusCode,
    };

    if (mapped.statusCode >= 500) {
      deps.logger.error('http.request_error', fields);
    } else {
      deps.logger.warn('http.request_error', fields);
    }

    if (mapped.headers !== undefined) {
      for (const [name, value] of Object.entries(mapped.headers)) {
        reply.header(name, value);
      }
    }

    return reply
      .status(mapped.statusCode)
      .send({ ok: false, error: mapped.error });
  });

  return app;
}
