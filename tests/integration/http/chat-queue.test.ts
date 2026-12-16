import { apiErrorEnvelopeSchema } from '@tablemate/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import type { ChatQueueLimits } from '../../../src/http/chat-queue.js';
import type { TurnRunner } from '../../../src/http/message-routes.js';
import { createTestHttpApp, type TestHttpApp } from '../../helpers/http-app.js';
import {
  createWebGuestHarness,
  type WebGuestHarness,
} from '../../helpers/web-guest-harness.js';

let httpApp: TestHttpApp | undefined;

afterEach(async () => {
  await httpApp?.close();
  httpApp = undefined;
});

function cookieHeader(harness: WebGuestHarness): string {
  return harness.cookie.serialize(harness.cookie.createGuestId()).split(';')[0] ?? '';
}

interface GateRunner {
  readonly runner: TurnRunner;
  readonly calls: string[];
  waitForStarts(count: number): Promise<void>;
  release(index: number): void;
  gateCount(): number;
  maxActive(): number;
}

/** A runner that blocks every turn until the test releases it. */
function createGateRunner(): GateRunner {
  const calls: string[] = [];
  let starts = 0;
  let active = 0;
  let peak = 0;
  const pendingGates: Array<() => void> = [];
  let startWaiters: Array<() => void> = [];

  return {
    calls,
    runner: {
      async runTurn(input) {
        calls.push(input);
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

async function createApp(
  limits: Partial<ChatQueueLimits>,
  gate: GateRunner,
): Promise<WebGuestHarness> {
  const harness = createWebGuestHarness();
  httpApp = await createTestHttpApp({
    harness,
    runner: gate.runner,
    turnAdmission: { limits },
  });

  return harness;
}

function postMessage(cookie: string) {
  return httpApp!.app.inject({
    method: 'POST',
    url: '/api/v1/messages',
    headers: { cookie },
    payload: { message: 'Hello' },
  });
}

describe('chat turn admission over HTTP', () => {
  it('rejects a second concurrent turn for one session with 429', async () => {
    const gate = createGateRunner();
    const harness = await createApp(
      { maxConcurrent: 1, maxQueued: 4, maxPendingPerSession: 0 },
      gate,
    );
    const cookie = cookieHeader(harness);

    const running = postMessage(cookie);
    await gate.waitForStarts(1);

    const rejected = await postMessage(cookie);

    expect(rejected.statusCode).toBe(429);
    const body = apiErrorEnvelopeSchema.parse(rejected.json());
    expect(body.error.code).toBe('RATE_LIMITED');
    expect(body.error.retryable).toBe(true);
    expect(Number(rejected.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(rejected.headers['cache-control']).toBe('no-store');
    expect(rejected.headers['vary']).toBe('cookie');
    expect(rejected.headers['x-content-type-options']).toBe('nosniff');
    expect(gate.calls).toEqual(['Hello']);

    gate.release(0);
    expect((await running).statusCode).toBe(200);
  });

  it('sheds a turn whose queue wait expired with 503 and never runs it', async () => {
    const gate = createGateRunner();
    const harness = await createApp(
      // The same 503 branch serves queue_timeout and queue_full_global; the
      // global-capacity behavior itself is covered by the queue unit suite.
      { maxConcurrent: 1, maxQueued: 4, maxQueueWaitMs: 0 },
      gate,
    );

    const rejected = await postMessage(cookieHeader(harness));

    expect(rejected.statusCode).toBe(503);
    const body = apiErrorEnvelopeSchema.parse(rejected.json());
    expect(body.error.code).toBe('SERVER_BUSY');
    expect(body.error.retryable).toBe(true);
    expect(Number(rejected.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(rejected.headers['cache-control']).toBe('no-store');
    expect(rejected.headers['vary']).toBe('cookie');
    expect(rejected.headers['x-content-type-options']).toBe('nosniff');
    expect(gate.calls).toEqual([]);
  });

  it('runs separate sessions concurrently when slots are available', async () => {
    const gate = createGateRunner();
    const harness = await createApp(
      { maxConcurrent: 2, maxQueued: 4, maxPendingPerSession: 1 },
      gate,
    );

    const first = postMessage(cookieHeader(harness));
    const second = postMessage(cookieHeader(harness));

    await gate.waitForStarts(2);
    expect(gate.maxActive()).toBe(2);

    gate.release(0);
    gate.release(1);

    expect((await first).statusCode).toBe(200);
    expect((await second).statusCode).toBe(200);
  });

  it('keeps same-session turns serialized and in order', async () => {
    const gate = createGateRunner();
    const harness = await createApp(
      { maxConcurrent: 2, maxQueued: 4, maxPendingPerSession: 1 },
      gate,
    );
    const cookie = cookieHeader(harness);

    const first = httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: { cookie },
      payload: { message: 'first' },
    });
    await gate.waitForStarts(1);

    const second = httpApp!.app.inject({
      method: 'POST',
      url: '/api/v1/messages',
      headers: { cookie },
      payload: { message: 'second' },
    });

    expect(gate.calls).toEqual(['first']);

    gate.release(0);
    await gate.waitForStarts(2);
    expect(gate.calls).toEqual(['first', 'second']);

    gate.release(1);
    expect((await first).statusCode).toBe(200);
    expect((await second).statusCode).toBe(200);
  });
});
