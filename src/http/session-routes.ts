import { emptyBodySchema, sessionStateDataSchema } from '@tablemate/contracts';
import type { FastifyInstance } from 'fastify';
import { DomainError } from '../domain/errors.js';
import type { CustomerSessionService } from '../services/customer-session.service.js';
import { envelope } from './envelope.js';
import { unauthorizedError } from './errors.js';
import type { GuestCookieCodec } from './guest-cookie.js';

/** Only the web-guest identity operations; Telegram and management stay out. */
export type WebGuestSessionService = Pick<
  CustomerSessionService,
  | 'getSessionIdForWebGuest'
  | 'findSessionIdForWebGuest'
  | 'getWebGuestSession'
  | 'resetWebGuestSession'
>;

export interface SessionRouteDependencies {
  readonly webGuestSessions: WebGuestSessionService;
  readonly guestCookie: GuestCookieCodec;
}

/**
 * Client bodies may not carry identity or authorization fields. Accepting only
 * an empty object keeps a stray `sessionId`, `customerId`, or `restaurantId` out
 * of the request flow instead of silently ignoring it.
 */
function assertEmptyBody(body: unknown): void {
  const parsed = emptyBodySchema.safeParse(body ?? {});
  if (!parsed.success) {
    throw new DomainError('VALIDATION_ERROR');
  }
}

/**
 * Guest session routes. The session is resolved from the signed cookie only;
 * request bodies and query strings never select a customer or tenant.
 */
export function registerSessionRoutes(
  app: FastifyInstance,
  deps: SessionRouteDependencies,
): void {
  app.post('/api/v1/sessions', async (request, reply) => {
    assertEmptyBody(request.body);

    const existing = deps.guestCookie.read(request.headers.cookie);
    const guestId = existing ?? deps.guestCookie.createGuestId();

    // Create the guest customer and active session when this is a first visit.
    await deps.webGuestSessions.getSessionIdForWebGuest(guestId);

    // Always re-issue so returning guests get a fresh signature and lifetime.
    reply.header('set-cookie', deps.guestCookie.serialize(guestId));

    return envelope(
      sessionStateDataSchema.parse(
        await deps.webGuestSessions.getWebGuestSession(guestId),
      ),
    );
  });

  app.get('/api/v1/session', async (request) => {
    const guestId = deps.guestCookie.read(request.headers.cookie);
    if (guestId === null) {
      throw unauthorizedError();
    }

    return envelope(
      sessionStateDataSchema.parse(
        await deps.webGuestSessions.getWebGuestSession(guestId),
      ),
    );
  });

  app.post('/api/v1/session/reset', async (request) => {
    const guestId = deps.guestCookie.read(request.headers.cookie);
    if (guestId === null) {
      throw unauthorizedError();
    }

    assertEmptyBody(request.body);
    await deps.webGuestSessions.resetWebGuestSession(guestId);

    return envelope(
      sessionStateDataSchema.parse(
        await deps.webGuestSessions.getWebGuestSession(guestId),
      ),
    );
  });
}
