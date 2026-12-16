import {
  apiErrorEnvelopeSchema,
  messageReplyDataSchema,
  successEnvelopeSchema,
} from '@tablemate/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import type { TurnRunner } from '../../../src/http/message-routes.js';
import {
  TEST_RATE_LIMIT_POLICY,
  TEST_WEB_ORIGIN,
  createTestHttpApp,
  type TestHttpApp,
} from '../../helpers/http-app.js';
import {
  createWebGuestHarness,
  type WebGuestHarness,
} from '../../helpers/web-guest-harness.js';

const replyEnvelopeSchema = successEnvelopeSchema(messageReplyDataSchema);

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

function cookieHeader(harness: WebGuestHarness, guestId?: string): string {
  const id = guestId ?? harness.cookie.createGuestId();
  return harness.cookie.serialize(id).split(';')[0] ?? '';
}

function recordingRunner(): TurnRunner & { readonly calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async runTurn(input) {
      calls.push(input);
      return { ok: true, text: `Reply to ${input}` };
    },
  };
}

async function createApp(): Promise<{
  readonly harness: WebGuestHarness;
  readonly runner: TurnRunner & { readonly calls: string[] };
}> {
  const harness = createWebGuestHarness();
  const runner = recordingRunner();
  httpApp = await createTestHttpApp({
    harness,
    runner,
    rateLimits: TEST_RATE_LIMIT_POLICY,
  });

  return { harness, runner };
}

function postMessage(
  cookie: string,
  headers: Record<string, string> = {},
  payload: unknown = { message: 'Hello' },
) {
  return httpApp!.app.inject({
    method: 'POST',
    url: '/api/v1/messages',
    headers: { cookie, ...headers },
    payload: payload as object,
  });
}

describe('state-changing origin enforcement', () => {
  it('accepts a request from the trusted web origin', async () => {
    const { harness } = await createApp();

    const response = await postMessage(cookieHeader(harness), {
      origin: TEST_WEB_ORIGIN,
    });

    expect(response.statusCode).toBe(200);
    expect(
      replyEnvelopeSchema.parse(response.json()).data.message.text,
    ).toBe('Reply to Hello');
  });

  it('accepts a request without fetch metadata from a non-browser client', async () => {
    const { harness } = await createApp();

    const response = await postMessage(cookieHeader(harness));

    expect(response.statusCode).toBe(200);
  });

  it('accepts a same-origin fetch without an Origin header', async () => {
    const { harness } = await createApp();

    const response = await postMessage(cookieHeader(harness), {
      'sec-fetch-site': 'same-origin',
    });

    expect(response.statusCode).toBe(200);
  });

  it.each([
    ['http://evil.example', 'a foreign origin'],
    ['http://localhost:3001', 'a different port'],
    ['https://localhost:3000', 'a different scheme'],
    ['null', 'the serialized null origin'],
    ['not-an-origin', 'a malformed origin'],
    ['http://localhost:3000/app', 'an origin with a path'],
  ])('rejects %s (%s)', async (origin) => {
    const { harness, runner } = await createApp();

    const response = await postMessage(cookieHeader(harness), { origin });

    expect(response.statusCode).toBe(403);
    const body = apiErrorEnvelopeSchema.parse(response.json());
    expect(body.error.code).toBe('REQUEST_ORIGIN_REJECTED');
    expect(body.error.retryable).toBe(false);
    expect(response.body).not.toContain(origin);
    expect(runner.calls).toHaveLength(0);
  });

  it.each(['cross-site', 'same-site', 'navigate'])(
    'rejects %s fetch metadata when Origin is absent',
    async (site) => {
      const { harness, runner } = await createApp();

      const response = await postMessage(cookieHeader(harness), {
        'sec-fetch-site': site,
      });

      expect(response.statusCode).toBe(403);
      expect(runner.calls).toHaveLength(0);
    },
  );

  it('keeps the private response headers on a rejected request', async () => {
    const { harness } = await createApp();

    const response = await postMessage(cookieHeader(harness), {
      origin: 'http://evil.example',
    });

    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['vary']).toBe('cookie');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('does not create a guest row for a cross-origin session create', async () => {
    const { harness } = await createApp();

    const response = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { origin: 'http://evil.example' },
      payload: {},
    });

    expect(response.statusCode).toBe(403);
    expect(harness.customerRepository.customers.size).toBe(0);
    expect(harness.sessionRepository.sessions.size).toBe(0);
  });

  it('accepts a same-origin session create', async () => {
    await createApp();

    const response = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      headers: { origin: TEST_WEB_ORIGIN },
      payload: {},
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['set-cookie']).toBeDefined();
  });

  it('rejects a cross-origin session reset and cart mutation', async () => {
    const { harness } = await createApp();
    const cookie = cookieHeader(harness);

    const reset = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/session/reset',
      headers: { cookie, origin: 'http://evil.example' },
      payload: {},
    });
    const add = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/cart/items',
      headers: { cookie, origin: 'http://evil.example' },
      payload: { menuItemId: 'chicken_biryani', quantity: 1 },
    });
    const update = await httpApp!.app.inject({
      method: 'PATCH',
      url: '/api/v1/cart/items/chicken_biryani',
      headers: { cookie, origin: 'http://evil.example' },
      payload: { quantity: 2 },
    });
    const remove = await httpApp!.app.inject({
      method: 'DELETE',
      url: '/api/v1/cart/items/chicken_biryani',
      headers: { cookie, origin: 'http://evil.example' },
    });

    for (const response of [reset, add, update, remove]) {
      expect(response.statusCode).toBe(403);
      expect(apiErrorEnvelopeSchema.parse(response.json()).error.code).toBe(
        'REQUEST_ORIGIN_REJECTED',
      );
    }
  });

  it('accepts a same-origin cart mutation', async () => {
    const { harness } = await createApp();

    const response = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/cart/items',
      headers: { cookie: cookieHeader(harness), origin: TEST_WEB_ORIGIN },
      payload: { menuItemId: 'chicken_biryani', quantity: 1 },
    });

    expect(response.statusCode).toBe(200);
  });

  it('never blocks reads, even with a foreign origin', async () => {
    const { harness } = await createApp();

    const menu = await httpApp!.app.inject({
      method: 'GET',
      url: '/api/v1/menu',
      headers: { origin: 'http://evil.example' },
    });
    const cart = await httpApp!.app.inject({
      method: 'GET',
      url: '/api/v1/cart',
      headers: {
        cookie: cookieHeader(harness),
        'sec-fetch-site': 'cross-site',
      },
    });

    expect(menu.statusCode).toBe(200);
    expect(cart.statusCode).toBe(200);
  });

  it('leaves the health probe outside origin enforcement', async () => {
    await createApp();

    const response = await httpApp!.app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'http://evil.example' },
    });

    expect(response.statusCode).toBe(200);
  });

  it('rejects a duplicated Origin header instead of picking one', async () => {
    const { harness } = await createApp();

    const response = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: {
        cookie: cookieHeader(harness),
        // Fastify joins repeated headers with ", ", which is not an origin.
        origin: `${TEST_WEB_ORIGIN}, http://evil.example`,
      },
      payload: { message: 'Hello' },
    });

    expect(response.statusCode).toBe(403);
  });
});
