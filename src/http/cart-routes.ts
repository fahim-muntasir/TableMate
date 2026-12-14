import {
  addCartItemBodySchema,
  cartDataSchema,
  cartItemParamsSchema,
  cartResponseDataSchema,
  emptyBodySchema,
  updateCartItemBodySchema,
  type CartData,
} from '@tablemate/contracts';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { DomainError } from '../domain/errors.js';
import { CURRENCY } from '../domain/types.js';
import type { CartService } from '../services/cart.service.js';
import { envelope } from './envelope.js';
import { unauthorizedError } from './errors.js';
import type { GuestCookieCodec } from './guest-cookie.js';
import type { WebGuestSessionService } from './session-routes.js';

/** Only the cart operations the customer HTTP adapter may call. */
export type CartRouteService = Pick<
  CartService,
  'getCart' | 'addItem' | 'updateQuantity' | 'removeItem'
>;

export interface CartRouteDependencies {
  readonly webGuestSessions: WebGuestSessionService;
  readonly guestCookie: GuestCookieCodec;
  readonly cartService: CartRouteService;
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

/**
 * Query strings may not select a customer, session, tenant, price, or total.
 * Rejecting them keeps client-supplied selectors from being silently ignored.
 */
function assertEmptyQuery(query: unknown): void {
  if (!emptyBodySchema.safeParse(query ?? {}).success) {
    throw new DomainError('VALIDATION_ERROR');
  }
}

function assertEmptyBody(body: unknown): void {
  if (!emptyBodySchema.safeParse(body ?? {}).success) {
    throw new DomainError('VALIDATION_ERROR');
  }
}

/**
 * A valid cookie without an active session has an empty cart. Building the
 * snapshot here avoids creating a customer or session on a read.
 */
function emptyCart(): CartData {
  return cartDataSchema.parse({
    lines: [],
    itemCount: 0,
    subtotalCents: 0,
    totalCents: 0,
    currency: CURRENCY,
  });
}

function cartResponse(cart: unknown) {
  return envelope(cartResponseDataSchema.parse({ cart }));
}

/**
 * Guest cart routes. Identity comes only from the signed cookie; every price,
 * availability check, quantity, and total comes from the existing cart service.
 */
export function registerCartRoutes(
  app: FastifyInstance,
  deps: CartRouteDependencies,
): void {
  app.get('/api/v1/cart', async (request) => {
    const guestId = requireGuestId(request, deps.guestCookie);
    assertEmptyQuery(request.query);

    const sessionId =
      await deps.webGuestSessions.findSessionIdForWebGuest(guestId);
    if (sessionId === null) {
      return cartResponse(emptyCart());
    }

    return cartResponse(deps.cartService.getCart(sessionId));
  });

  app.post('/api/v1/cart/items', async (request) => {
    const guestId = requireGuestId(request, deps.guestCookie);
    assertEmptyQuery(request.query);

    const body = addCartItemBodySchema.safeParse(request.body);
    if (!body.success) {
      throw new DomainError('VALIDATION_ERROR');
    }

    const sessionId =
      await deps.webGuestSessions.getSessionIdForWebGuest(guestId);

    return cartResponse(
      deps.cartService.addItem(
        sessionId,
        body.data.menuItemId,
        body.data.quantity,
      ),
    );
  });

  app.patch<{ Params: { menuItemId: string } }>(
    '/api/v1/cart/items/:menuItemId',
    async (request) => {
      const guestId = requireGuestId(request, deps.guestCookie);
      assertEmptyQuery(request.query);

      const params = cartItemParamsSchema.safeParse(request.params);
      if (!params.success) {
        throw new DomainError('VALIDATION_ERROR');
      }

      const body = updateCartItemBodySchema.safeParse(request.body);
      if (!body.success) {
        throw new DomainError('VALIDATION_ERROR');
      }

      const sessionId =
        await deps.webGuestSessions.getSessionIdForWebGuest(guestId);

      return cartResponse(
        deps.cartService.updateQuantity(
          sessionId,
          params.data.menuItemId,
          body.data.quantity,
        ),
      );
    },
  );

  app.delete<{ Params: { menuItemId: string } }>(
    '/api/v1/cart/items/:menuItemId',
    async (request) => {
      const guestId = requireGuestId(request, deps.guestCookie);
      assertEmptyQuery(request.query);

      const params = cartItemParamsSchema.safeParse(request.params);
      if (!params.success) {
        throw new DomainError('VALIDATION_ERROR');
      }

      assertEmptyBody(request.body);

      const sessionId =
        await deps.webGuestSessions.getSessionIdForWebGuest(guestId);

      return cartResponse(
        deps.cartService.removeItem(sessionId, params.data.menuItemId),
      );
    },
  );
}
