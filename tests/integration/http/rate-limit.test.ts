import { apiErrorEnvelopeSchema } from '@tablemate/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import type { RateLimitPolicy } from '../../../src/http/rate-limit-policy.js';
import type { TurnRunner } from '../../../src/http/message-routes.js';
import {
  TEST_RATE_LIMIT_POLICY,
  createTestHttpApp,
  type TestHttpApp,
} from '../../helpers/http-app.js';
import {
  createWebGuestHarness,
  type WebGuestHarness,
} from '../../helpers/web-guest-harness.js';

const ONE_MINUTE = 60_000;

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

function policy(overrides: Partial<RateLimitPolicy>): RateLimitPolicy {
  return { ...TEST_RATE_LIMIT_POLICY, ...overrides };
}

function cookieHeader(harness: WebGuestHarness): string {
  return harness.cookie.serialize(harness.cookie.createGuestId()).split(';')[0] ?? '';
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

async function createApp(
  rateLimits: RateLimitPolicy,
  runner: TurnRunner = recordingRunner(),
): Promise<{ readonly harness: WebGuestHarness; readonly runner: TurnRunner }> {
  const harness = createWebGuestHarness();
  httpApp = await createTestHttpApp({ harness, runner, rateLimits });
  return { harness, runner };
}

interface PostOptions {
  readonly cookie?: string;
  readonly remoteAddress?: string;
  readonly headers?: Record<string, string>;
}

function postMessage(options: PostOptions = {}) {
  return httpApp!.app.inject({
    method: 'POST',
    url: '/api/v1/messages',
    ...(options.remoteAddress === undefined
      ? {}
      : { remoteAddress: options.remoteAddress }),
    headers: {
      ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
      ...(options.headers ?? {}),
    },
    payload: { message: 'Hello' },
  });
}

describe('chat turn rate limiting', () => {
  it('enforces a per-guest budget without affecting another guest', async () => {
    const { harness } = await createApp(
      policy({ chatGuest: { capacity: 2, windowMs: ONE_MINUTE } }),
    );
    const guestA = cookieHeader(harness);
    const guestB = cookieHeader(harness);

    expect((await postMessage({ cookie: guestA })).statusCode).toBe(200);
    expect((await postMessage({ cookie: guestA })).statusCode).toBe(200);

    const limited = await postMessage({ cookie: guestA });
    expect(limited.statusCode).toBe(429);
    const body = apiErrorEnvelopeSchema.parse(limited.json());
    expect(body.error.code).toBe('RATE_LIMITED');
    expect(body.error.retryable).toBe(true);
    expect(body.error.message).not.toContain(guestA);

    expect((await postMessage({ cookie: guestB })).statusCode).toBe(200);
  });

  it('enforces a per-peer budget across guests', async () => {
    const { harness } = await createApp(
      policy({ chatIp: { capacity: 2, windowMs: ONE_MINUTE } }),
    );

    expect((await postMessage({ cookie: cookieHeader(harness) })).statusCode).toBe(200);
    expect((await postMessage({ cookie: cookieHeader(harness) })).statusCode).toBe(200);

    const limited = await postMessage({ cookie: cookieHeader(harness) });
    expect(limited.statusCode).toBe(429);

    // A different socket peer keeps its own budget.
    expect(
      (
        await postMessage({
          cookie: cookieHeader(harness),
          remoteAddress: '203.0.113.9',
        })
      ).statusCode,
    ).toBe(200);
  });

  it('ignores client-supplied forwarding headers when identifying the peer', async () => {
    const { harness } = await createApp(
      policy({ chatIp: { capacity: 1, windowMs: ONE_MINUTE } }),
    );

    expect(
      (
        await postMessage({
          cookie: cookieHeader(harness),
          headers: { 'x-forwarded-for': '198.51.100.1' },
        })
      ).statusCode,
    ).toBe(200);

    const spoofed = await postMessage({
      cookie: cookieHeader(harness),
      headers: {
        'x-forwarded-for': '198.51.100.2',
        'x-real-ip': '198.51.100.3',
        forwarded: 'for=198.51.100.4',
      },
    });

    expect(spoofed.statusCode).toBe(429);
  });

  it('returns a positive Retry-After and keeps the private headers', async () => {
    const { harness } = await createApp(
      policy({ chatGuest: { capacity: 1, windowMs: ONE_MINUTE } }),
    );
    const cookie = cookieHeader(harness);

    await postMessage({ cookie });
    const limited = await postMessage({ cookie });

    expect(limited.statusCode).toBe(429);
    const retryAfter = limited.headers['retry-after'];
    expect(typeof retryAfter).toBe('string');
    expect(Number(retryAfter)).toBeGreaterThanOrEqual(1);
    expect(Number.isInteger(Number(retryAfter))).toBe(true);
    expect(limited.headers['cache-control']).toBe('no-store');
    expect(limited.headers['vary']).toBe('cookie');
    expect(limited.headers['x-content-type-options']).toBe('nosniff');
  });

  it('never runs the agent on a limited turn', async () => {
    const runner = recordingRunner();
    const { harness } = await createApp(
      policy({ chatGuest: { capacity: 1, windowMs: ONE_MINUTE } }),
      runner,
    );
    const cookie = cookieHeader(harness);

    await postMessage({ cookie });
    await postMessage({ cookie });

    expect(runner.calls).toHaveLength(1);
  });
});

describe('non-chat rate limiting', () => {
  it('limits guest session creation per peer', async () => {
    await createApp(
      policy({ sessionCreateIp: { capacity: 1, windowMs: ONE_MINUTE } }),
    );

    const first = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      payload: {},
    });
    const second = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      payload: {},
    });
    const otherPeer = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/sessions',
      remoteAddress: '203.0.113.9',
      payload: {},
    });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(429);
    expect(otherPeer.statusCode).toBe(200);
  });

  it('limits cart mutations per guest', async () => {
    const { harness } = await createApp(
      policy({ mutationGuest: { capacity: 1, windowMs: ONE_MINUTE } }),
    );
    const cookie = cookieHeader(harness);

    const first = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/cart/items',
      headers: { cookie },
      payload: { menuItemId: 'chicken_biryani', quantity: 1 },
    });
    const second = await httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/cart/items',
      headers: { cookie },
      payload: { menuItemId: 'chicken_biryani', quantity: 1 },
    });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(429);
  });

  it('limits reads per peer and per guest', async () => {
    const { harness } = await createApp(
      policy({ readIp: { capacity: 2, windowMs: ONE_MINUTE } }),
    );

    expect((await httpApp!.app.inject({ method: 'GET', url: '/api/v1/menu' })).statusCode).toBe(200);
    expect((await httpApp!.app.inject({ method: 'GET', url: '/api/v1/menu' })).statusCode).toBe(200);

    const limited = await httpApp!.app.inject({
      method: 'GET',
      url: '/api/v1/menu',
      headers: { cookie: cookieHeader(harness) },
    });
    expect(limited.statusCode).toBe(429);
  });

  it('limits reads per guest identity', async () => {
    const { harness } = await createApp(
      policy({ readGuest: { capacity: 1, windowMs: ONE_MINUTE } }),
    );
    const guestA = cookieHeader(harness);
    const guestB = cookieHeader(harness);

    const first = await httpApp!.app.inject({
      method: 'GET',
      url: '/api/v1/cart',
      headers: { cookie: guestA },
    });
    const second = await httpApp!.app.inject({
      method: 'GET',
      url: '/api/v1/cart',
      headers: { cookie: guestA },
    });
    const other = await httpApp!.app.inject({
      method: 'GET',
      url: '/api/v1/cart',
      headers: { cookie: guestB },
    });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(429);
    expect(other.statusCode).toBe(200);
  });

  it('leaves the health probe unmetered', async () => {
    await createApp(policy({ readIp: { capacity: 1, windowMs: ONE_MINUTE } }));

    expect((await httpApp!.app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
    expect((await httpApp!.app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
  });
});
