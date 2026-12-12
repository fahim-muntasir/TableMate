import {
  apiErrorEnvelopeSchema,
  sessionStateDataSchema,
  successEnvelopeSchema,
} from '@tablemate/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { GUEST_COOKIE_TTL_MS } from '../../../src/http/guest-cookie.js';
import { createTestHttpApp, type TestHttpApp } from '../../helpers/http-app.js';
import {
  createWebGuestHarness,
  type WebGuestHarness,
} from '../../helpers/web-guest-harness.js';

const sessionEnvelopeSchema = successEnvelopeSchema(sessionStateDataSchema);

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

async function createApp() {
  const harness = createWebGuestHarness();
  httpApp = await createTestHttpApp({
    webGuestSessions: harness.service,
    guestCookie: harness.cookie,
  });

  return { harness };
}

function cookiePair(response: { headers: Record<string, unknown> }): string {
  const header = response.headers['set-cookie'];
  const value =
    typeof header === 'string'
      ? header
      : Array.isArray(header) && typeof header[0] === 'string'
        ? header[0]
        : undefined;
  if (value === undefined) {
    throw new Error('expected a Set-Cookie header');
  }

  return value.split(';')[0] ?? '';
}

function guestIdOf(harness: WebGuestHarness, cookie: string): string {
  const guestId = harness.cookie.read(cookie);
  if (guestId === null) {
    throw new Error('expected a valid guest cookie');
  }
  return guestId;
}

function activeSessionIds(harness: WebGuestHarness): readonly string[] {
  return [...harness.sessionRepository.sessions.values()]
    .filter((session) => session.status === 'ACTIVE')
    .map((session) => session.sessionId);
}

describe('HTTP web guest sessions', () => {
  it('creates a guest session and sets a safe signed cookie', async () => {
    const { harness } = await createApp();

    const response = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
    });

    expect(response.statusCode).toBe(200);
    const body = sessionEnvelopeSchema.parse(response.json());
    expect(body.data.active).toBe(true);
    expect(body.data.startedAt).toBe(new Date(Date.parse('2026-12-12T00:00:00.000Z')).toISOString());

    const header = response.headers['set-cookie'];
    const raw = Array.isArray(header) ? header[0] : header;
    expect(raw).toContain('HttpOnly');
    expect(raw).toContain('SameSite=Lax');
    expect(raw).toContain('Path=/');
    expect(raw).toContain('Max-Age=2592000');
    expect(raw).not.toContain('Secure');

    const cookie = cookiePair(response);
    const guestId = guestIdOf(harness, cookie);
    expect(cookie).not.toContain('session_');
    expect(harness.customerRepository.customers.size).toBe(1);
    expect(activeSessionIds(harness)).toHaveLength(1);
    expect(response.body).not.toContain('session_');
    expect(response.body).not.toContain(guestId);
    expect(response.body).not.toContain(
      [...harness.customerRepository.customers.keys()][0] as string,
    );
  });

  it('resumes the same session for a returning guest', async () => {
    const { harness } = await createApp();
    const first = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
    });
    const cookie = cookiePair(first);

    const second = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie },
    });

    expect(second.statusCode).toBe(200);
    expect(sessionEnvelopeSchema.parse(second.json()).data.startedAt).toBe(
      sessionEnvelopeSchema.parse(first.json()).data.startedAt,
    );
    expect(harness.customerRepository.customers.size).toBe(1);
    expect(activeSessionIds(harness)).toHaveLength(1);
  });

  it('returns the current state for a valid cookie', async () => {
    const { harness } = await createApp();
    const created = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
    });
    const cookie = cookiePair(created);

    const response = await httpApp!.app.inject({
      method: 'GET',
      url: '/api/v1/session',
      headers: { cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(sessionEnvelopeSchema.parse(response.json()).data).toEqual(
      sessionEnvelopeSchema.parse(created.json()).data,
    );
    expect(harness.sessionRepository.sessions.size).toBe(1);
  });

  it('rejects a missing, malformed, tampered, or expired cookie without writing', async () => {
    const { harness } = await createApp();
    const created = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
    });
    const cookie = cookiePair(created);
    const guestId = guestIdOf(harness, cookie);
    const tampered = `tm_guest=v1.${guestId}.${Math.floor(Date.now() / 1000)}.${'A'.repeat(43)}`;

    for (const headers of [
      {},
      { cookie: 'tm_guest=not-a-token' },
      { cookie: tampered },
      { cookie: `${cookie}; ${cookie}` },
    ]) {
      const response = await httpApp!.app.inject({
        method: 'GET',
        url: '/api/v1/session',
        headers,
      });

      expect(response.statusCode).toBe(401);
      expect(apiErrorEnvelopeSchema.parse(response.json())).toEqual({
        ok: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'A valid guest session is required.',
          retryable: false,
        },
      });
      expect(response.headers['set-cookie']).toBeUndefined();
    }

    harness.clock.advance(GUEST_COOKIE_TTL_MS + 1);
    const expired = await httpApp!.app.inject({
      method: 'GET',
      url: '/api/v1/session',
      headers: { cookie },
    });
    expect(expired.statusCode).toBe(401);
    expect(harness.customerRepository.customers.size).toBe(1);
    expect(harness.sessionRepository.sessions.size).toBe(1);
  });

  it('resets the guest to a fresh session and clears the cart and history', async () => {
    const { harness } = await createApp();
    const created = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
    });
    const cookie = cookiePair(created);
    const guestId = guestIdOf(harness, cookie);
    const customer = [...harness.customerRepository.customers.values()][0]!;
    const oldSessionId = [...harness.sessionRepository.sessions.keys()][0]!;
    harness.cartService.addItem(oldSessionId, 'vegetable_samosa', 1);
    await harness.sessionStore.updateSession(oldSessionId, [
      { role: 'user', content: 'Hello' },
    ]);

    const response = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/session/reset',
      headers: { cookie },
    });

    expect(response.statusCode).toBe(200);
    const state = sessionEnvelopeSchema.parse(response.json()).data;
    expect(state.active).toBe(true);
    const remaining = activeSessionIds(harness);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]).not.toBe(oldSessionId);
    expect(harness.sessionRepository.sessions.has(oldSessionId)).toBe(false);
    expect(harness.cartService.getCart(oldSessionId).itemCount).toBe(0);
    expect(harness.customerRepository.customers.size).toBe(1);
    expect([...harness.customerRepository.customers.keys()][0]).toBe(customer.id);
    expect(harness.cookie.read(cookie)).toBe(guestId);
  });

  it('rejects client-supplied identity fields without creating state', async () => {
    const { harness } = await createApp();

    const createResponse = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      payload: {
        sessionId: 'session_00000000-0000-4000-8000-000000000001',
        customerId: 'customer_1',
      },
    });

    expect(createResponse.statusCode).toBe(400);
    expect(apiErrorEnvelopeSchema.parse(createResponse.json()).error.code).toBe(
      'VALIDATION_ERROR',
    );
    expect(harness.customerRepository.customers.size).toBe(0);
    expect(harness.sessionRepository.sessions.size).toBe(0);

    const created = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
    });
    const cookie = cookiePair(created);
    const oldSessionId = [...harness.sessionRepository.sessions.keys()][0]!;

    const resetResponse = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/session/reset',
      headers: { cookie },
      payload: { customerId: 'customer_1' },
    });

    expect(resetResponse.statusCode).toBe(400);
    expect(harness.sessionRepository.sessions.has(oldSessionId)).toBe(true);
  });

  it('keeps two browser guests isolated', async () => {
    const { harness } = await createApp();
    const first = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
    });
    const second = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
    });

    const firstCookie = cookiePair(first);
    const secondCookie = cookiePair(second);

    expect(guestIdOf(harness, firstCookie)).not.toBe(
      guestIdOf(harness, secondCookie),
    );
    expect(harness.customerRepository.customers.size).toBe(2);
    expect(activeSessionIds(harness)).toHaveLength(2);

    const resetFirst = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/session/reset',
      headers: { cookie: firstCookie },
    });
    expect(resetFirst.statusCode).toBe(200);
    expect(harness.customerRepository.customers.size).toBe(2);
    expect(activeSessionIds(harness)).toHaveLength(2);
  });

  it('issues a new identity when an expired cookie is presented to create', async () => {
    const { harness } = await createApp();
    const created = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
    });
    const cookie = cookiePair(created);
    harness.clock.advance(GUEST_COOKIE_TTL_MS + 1);

    const response = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { cookie },
    });

    expect(response.statusCode).toBe(200);
    expect(cookiePair(response)).not.toBe(cookie);
    expect(harness.customerRepository.customers.size).toBe(2);
  });
});
