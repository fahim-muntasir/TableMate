import {
  apiErrorEnvelopeSchema,
  messageReplyDataSchema,
  successEnvelopeSchema,
} from '@tablemate/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { GUEST_COOKIE_TTL_MS } from '../../../src/http/guest-cookie.js';
import type { TurnRunner } from '../../../src/http/message-routes.js';
import { createTestHttpApp, type TestHttpApp } from '../../helpers/http-app.js';
import { tamperCookieSignature } from '../../helpers/tamper-cookie.js';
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

interface RecordingRunner extends TurnRunner {
  readonly calls: ReadonlyArray<{ input: string; sessionId: string | undefined }>;
}

function recordingRunner(
  reply: (input: string) => string = (input) => `Reply to ${input}`,
): RecordingRunner {
  const calls: Array<{ input: string; sessionId: string | undefined }> = [];
  return {
    calls,
    async runTurn(input, sessionId) {
      calls.push({ input, sessionId });
      return { ok: true, text: reply(input) };
    },
  };
}

async function createApp(runner: TurnRunner, harness = createWebGuestHarness()) {
  httpApp = await createTestHttpApp({
    webGuestSessions: harness.service,
    guestCookie: harness.cookie,
    runner,
    conversationHistory: harness.conversationHistory,
  });
  return harness;
}

function post(cookie: string, payload: unknown) {
  return httpApp!.app.inject({
    method: 'POST',
    url: '/api/v1/messages',
    headers: { cookie },
    payload: payload as object,
  });
}

describe('POST /api/v1/messages', () => {
  it('requires a valid signed guest cookie', async () => {
    const runner = recordingRunner();
    const harness = await createApp(runner);
    const valid = cookieHeader(harness);
    const tampered = tamperCookieSignature(valid);

    for (const headers of [
      {},
      { cookie: 'tm_guest=not-a-token' },
      { cookie: tampered },
    ]) {
      const response = await httpApp!.app.inject({
        method: 'POST',
        url: '/api/v1/messages',
        headers,
        payload: { message: 'Hello' },
      });

      expect(response.statusCode).toBe(401);
      expect(apiErrorEnvelopeSchema.parse(response.json()).error.code).toBe(
        'UNAUTHORIZED',
      );
    }

    expect(runner.calls).toHaveLength(0);
    expect(harness.customerRepository.customers.size).toBe(0);
  });

  it('rejects an expired cookie before running a turn', async () => {
    const runner = recordingRunner();
    const harness = await createApp(runner);
    const cookie = cookieHeader(harness);
    harness.clock.advance(GUEST_COOKIE_TTL_MS + 1);

    const response = await post(cookie, { message: 'Hello' });

    expect(response.statusCode).toBe(401);
    expect(runner.calls).toHaveLength(0);
  });

  it('runs the trimmed text through the runner with the cookie session', async () => {
    const runner = recordingRunner();
    const harness = await createApp(runner);
    const response = await post(cookieHeader(harness), {
      message: '  What do you recommend?  ',
    });

    expect(response.statusCode).toBe(200);
    expect(replyEnvelopeSchema.parse(response.json())).toEqual({
      ok: true,
      data: {
        message: {
          role: 'assistant',
          text: 'Reply to What do you recommend?',
        },
      },
    });

    const sessionId = [...harness.sessionRepository.sessions.keys()][0];
    expect(runner.calls).toEqual([
      { input: 'What do you recommend?', sessionId },
    ]);
    expect(response.body).not.toContain('session_');
    expect(response.body).not.toContain('guest_');
  });

  it('rejects invalid bodies without running a turn or creating state', async () => {
    const runner = recordingRunner();
    const harness = await createApp(runner);
    const cookie = cookieHeader(harness);

    const bodies = [
      {},
      { message: '' },
      { message: '   ' },
      { message: 42 },
      { message: 'a'.repeat(2_001) },
    ];

    for (const payload of bodies) {
      const response = await post(cookie, payload);
      expect(response.statusCode).toBe(400);
      expect(apiErrorEnvelopeSchema.parse(response.json()).error.code).toBe(
        'VALIDATION_ERROR',
      );
    }

    expect(runner.calls).toHaveLength(0);
    expect(harness.customerRepository.customers.size).toBe(0);
    expect(harness.sessionRepository.sessions.size).toBe(0);
  });

  it('rejects client-supplied identity, tenant, price, and confirmation fields', async () => {
    const runner = recordingRunner();
    const harness = await createApp(runner);
    const cookie = cookieHeader(harness);

    for (const extra of [
      { sessionId: 'session_00000000-0000-4000-8000-000000000001' },
      { customerId: 'customer_1' },
      { restaurantId: 'tablemate_bistro' },
      { priceCents: 1_000 },
      { totalCents: 1_000 },
      { confirmationId: 'conf_00000000-0000-4000-8000-000000000001' },
    ]) {
      const response = await post(cookie, { message: 'Hello', ...extra });
      expect(response.statusCode).toBe(400);
    }

    expect(runner.calls).toHaveLength(0);
    expect(harness.customerRepository.customers.size).toBe(0);
  });

  it('maps each runner failure to a safe error envelope', async () => {
    const cases = [
      { code: 'INVALID_INPUT', status: 400, errorCode: 'VALIDATION_ERROR', message: 'Safe runner text.' },
      { code: 'INVALID_SESSION', status: 401, errorCode: 'SESSION_NOT_FOUND', message: 'Safe runner text.' },
      { code: 'SESSION_NOT_FOUND', status: 401, errorCode: 'SESSION_NOT_FOUND', message: 'Safe runner text.' },
      { code: 'MAX_TURNS', status: 503, errorCode: 'MAX_TURNS', message: 'Safe runner text.' },
      { code: 'MODEL_ERROR', status: 503, errorCode: 'MODEL_ERROR', message: 'Safe runner text.' },
      { code: 'INTERNAL_ERROR', status: 500, errorCode: 'INTERNAL_ERROR', message: 'Safe runner text.' },
      {
        code: 'UNEXPECTED',
        status: 500,
        errorCode: 'INTERNAL_ERROR',
        message: 'Something went wrong. Please try again.',
      },
    ] as const;

    for (const entry of cases) {
      const harness = createWebGuestHarness();
      await createApp(
        {
          runTurn: async () => ({
            ok: false,
            code: entry.code,
            text: 'Safe runner text.',
          }),
        },
        harness,
      );

      const response = await post(cookieHeader(harness), { message: 'Hello' });
      expect(response.statusCode).toBe(entry.status);
      const body = apiErrorEnvelopeSchema.parse(response.json());
      expect(body.error.code).toBe(entry.errorCode);
      expect(body.error.message).toBe(entry.message);
      expect(response.body).not.toContain('secret');
      await httpApp?.close();
      httpApp = undefined;
    }
  });

  it('returns a safe internal error when the runner throws', async () => {
    const harness = createWebGuestHarness();
    await createApp(
      {
        runTurn: async () => {
          throw new Error(
            'provider failed with secret token at C:\\private\\provider.js',
          );
        },
      },
      harness,
    );

    const response = await post(cookieHeader(harness), { message: 'Hello' });

    expect(response.statusCode).toBe(500);
    const body = apiErrorEnvelopeSchema.parse(response.json());
    expect(body.error.code).toBe('INTERNAL_ERROR');
    expect(response.body).not.toContain('secret');
    expect(response.body).not.toContain('provider.js');
    expect(httpApp!.logs.join('\n')).not.toContain('secret');
    expect(httpApp!.logs.join('\n')).not.toContain('provider.js');
  });

  it('keeps separate sessions and histories for different guests', async () => {
    const seen = new Set<string>();
    const harness = await createApp({
      async runTurn(input, sessionId) {
        seen.add(sessionId ?? 'missing');
        return { ok: true, text: `Echo: ${input}` };
      },
    });

    const guestA = cookieHeader(harness);
    const guestB = cookieHeader(harness);

    await post(guestA, { message: 'Guest A message' });
    await post(guestB, { message: 'Guest B message' });

    expect(seen.size).toBe(2);
    expect(harness.sessionRepository.sessions.size).toBe(2);
  });

  it('serializes concurrent turns for one guest', async () => {
    const harness = createWebGuestHarness();
    const gate = createGateRunner();
    await createApp(gate.runner, harness);
    const guest = cookieHeader(harness);

    const first = post(guest, { message: 'one' });
    const second = post(guest, { message: 'two' });

    await gate.waitForStarts(1);
    expect(gate.gateCount()).toBe(1);

    gate.release(0);
    await first;
    await gate.waitForStarts(2);
    gate.release(1);
    await second;

    expect(gate.maxActive()).toBe(1);
  });

  it('runs concurrent turns for different guests independently', async () => {
    const harness = createWebGuestHarness();
    const gate = createGateRunner();
    await createApp(gate.runner, harness);
    const guestA = cookieHeader(harness);
    const guestB = cookieHeader(harness);

    const first = post(guestA, { message: 'one' });
    const second = post(guestB, { message: 'two' });

    await gate.waitForStarts(2);
    expect(gate.gateCount()).toBe(2);
    expect(gate.maxActive()).toBe(2);

    gate.release(0);
    gate.release(1);
    await Promise.all([first, second]);
  });

  it('answers a real HTTP request instead of treating the consumed body stream as an abort', async () => {
    const runner = recordingRunner();
    const harness = await createApp(runner);
    const cookie = cookieHeader(harness);
    const address = await httpApp!.app.listen({
      port: 0,
      host: '127.0.0.1',
    });

    try {
      const response = await fetch(`${address}/api/v1/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ message: 'Hello over TCP' }),
      });

      expect(response.status).toBe(200);
      const body = replyEnvelopeSchema.parse(await response.json());
      expect(body.data.message.text).toBe('Reply to Hello over TCP');
      expect(runner.calls).toHaveLength(1);
    } finally {
      await httpApp!.close();
      httpApp = undefined;
    }
  });
});

interface GateRunner {
  readonly runner: TurnRunner;
  waitForStarts(count: number): Promise<void>;
  release(index: number): void;
  gateCount(): number;
  maxActive(): number;
}

/**
 * A runner that blocks every turn until the test releases it. `waitForStarts`
 * resolves only when the requested number of turns have actually begun, so the
 * concurrency assertions never depend on wall-clock timing.
 */
function createGateRunner(): GateRunner {
  let starts = 0;
  let active = 0;
  let peak = 0;
  const pendingGates: Array<() => void> = [];
  let startWaiters: Array<() => void> = [];

  return {
    runner: {
      async runTurn(input) {
        starts += 1;
        active += 1;
        peak = Math.max(peak, active);
        const waiting = startWaiters;
        startWaiters = [];
        for (const notify of waiting) {
          notify();
        }

        await new Promise<void>((resolve) => {
          pendingGates.push(resolve);
        });
        active -= 1;
        return { ok: true, text: `Echo: ${input}` };
      },
    },

    async waitForStarts(count) {
      while (starts < count) {
        await new Promise<void>((resolve) => {
          startWaiters.push(resolve);
        });
      }
    },

    release(index) {
      pendingGates[index]?.();
    },

    gateCount() {
      return pendingGates.length;
    },

    maxActive() {
      return peak;
    },
  };
}
