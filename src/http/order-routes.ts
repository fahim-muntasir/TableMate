import {
  emptyBodySchema,
  orderDataSchema,
  orderParamsSchema,
  orderResponseDataSchema,
  pendingOrderResponseDataSchema,
  type OrderData,
} from '@tablemate/contracts';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { DomainError } from '../domain/errors.js';
import type { Order } from '../domain/types.js';
import type { OrderService } from '../services/order.service.js';
import { envelope } from './envelope.js';
import { unauthorizedError } from './errors.js';
import type { GuestCookieCodec } from './guest-cookie.js';
import type { WebGuestSessionService } from './session-routes.js';

/** Only the order read the customer HTTP adapter may call. */
export type OrderRouteService = Pick<OrderService, 'getOrder'>;

/**
 * The only approval-workflow operation exposed to HTTP is this read. Approval
 * mutations, grants, and confirmation identifiers stay inside the runner.
 */
export interface PendingOrderReader {
  getPendingOrder(sessionId: string): Order | undefined;
}

export interface OrderRouteDependencies {
  readonly webGuestSessions: WebGuestSessionService;
  readonly guestCookie: GuestCookieCodec;
  readonly orderReader: OrderRouteService;
  readonly pendingOrderReader: PendingOrderReader;
}

function requireGuestId(
  request: FastifyRequest,
  cookie: GuestCookieCodec,
): string {
  const guestId = cookie.read(request.headers.cookie);
  if (guestId === null) {
    throw unauthorizedError();
  }
  return guestId;
}

function assertEmptyQuery(query: unknown): void {
  if (!emptyBodySchema.safeParse(query ?? {}).success) {
    throw new DomainError('VALIDATION_ERROR');
  }
}

/**
 * Projects an internal order snapshot onto the public DTO. Session ownership,
 * the cart fingerprint, and confirmation data never cross this boundary.
 */
export function toOrderData(order: Order): OrderData {
  return orderDataSchema.parse({
    orderId: order.orderId,
    status: order.status,
    lines: order.lines.map((line) => ({ ...line })),
    itemCount: order.itemCount,
    subtotalCents: order.subtotalCents,
    totalCents: order.totalCents,
    currency: order.currency,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    expiresAt: order.expiresAt ?? null,
    confirmedAt: order.confirmedAt ?? null,
    cancelledAt: order.cancelledAt ?? null,
  });
}

/**
 * Guest order reads. Identity comes only from the signed cookie and a missing
 * session never creates state. Confirmation is deliberately absent: yes/no
 * remains an ordinary message handled by the existing runner workflow.
 */
export function registerOrderRoutes(
  app: FastifyInstance,
  deps: OrderRouteDependencies,
): void {
  app.get('/api/v1/orders/pending', async (request) => {
    const guestId = requireGuestId(request, deps.guestCookie);
    assertEmptyQuery(request.query);

    const sessionId =
      await deps.webGuestSessions.findSessionIdForWebGuest(guestId);
    if (sessionId === null) {
      return envelope(pendingOrderResponseDataSchema.parse({ order: null }));
    }

    const pending = deps.pendingOrderReader.getPendingOrder(sessionId);

    return envelope(
      pendingOrderResponseDataSchema.parse({
        order: pending === undefined ? null : toOrderData(pending),
      }),
    );
  });

  app.get<{ Params: { orderId: string } }>(
    '/api/v1/orders/:orderId',
    async (request) => {
      const guestId = requireGuestId(request, deps.guestCookie);
      assertEmptyQuery(request.query);

      const params = orderParamsSchema.safeParse(request.params);
      if (!params.success) {
        throw new DomainError('VALIDATION_ERROR');
      }

      const sessionId =
        await deps.webGuestSessions.findSessionIdForWebGuest(guestId);
      if (sessionId === null) {
        throw new DomainError('ORDER_NOT_FOUND');
      }

      const order = deps.orderReader.getOrder(sessionId, params.data.orderId);

      return envelope(
        orderResponseDataSchema.parse({ order: toOrderData(order) }),
      );
    },
  );
}
