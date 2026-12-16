import { describe, expect, it } from 'vitest';
import { createTokenBucketStore } from '../../../src/http/rate-limiter.js';

function createClock(start = 0): {
  readonly now: () => number;
  advance(ms: number): void;
} {
  let current = start;
  return {
    now: () => current,
    advance: (ms) => {
      current += ms;
    },
  };
}

const ONE_MINUTE = 60_000;

describe('token bucket store', () => {
  it('allows a burst up to capacity and then rejects', () => {
    const store = createTokenBucketStore({ now: () => 0 });
    const limit = { capacity: 2, windowMs: ONE_MINUTE };

    expect(store.consume('key', limit)).toEqual({ allowed: true });
    expect(store.consume('key', limit)).toEqual({ allowed: true });
    expect(store.consume('key', limit)).toEqual({
      allowed: false,
      retryAfterSeconds: 30,
    });
  });

  it('reports a shorter wait as the bucket refills', () => {
    const clock = createClock();
    const store = createTokenBucketStore({ now: clock.now });
    const limit = { capacity: 2, windowMs: ONE_MINUTE };

    store.consume('key', limit);
    store.consume('key', limit);

    clock.advance(15_000);
    expect(store.consume('key', limit)).toEqual({
      allowed: false,
      retryAfterSeconds: 15,
    });

    clock.advance(15_000);
    expect(store.consume('key', limit)).toEqual({ allowed: true });
  });

  it('rounds a short wait up to at least one second', () => {
    const store = createTokenBucketStore({ now: () => 0 });
    const limit = { capacity: 1_000, windowMs: ONE_MINUTE };

    for (let index = 0; index < 1_000; index += 1) {
      expect(store.consume('key', limit)).toEqual({ allowed: true });
    }

    expect(store.consume('key', limit)).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it('keeps budgets independent per key', () => {
    const store = createTokenBucketStore({ now: () => 0 });
    const limit = { capacity: 1, windowMs: ONE_MINUTE };

    expect(store.consume('first', limit)).toEqual({ allowed: true });
    expect(store.consume('first', limit)).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });
    expect(store.consume('second', limit)).toEqual({ allowed: true });
  });

  it('never refills beyond capacity', () => {
    const clock = createClock();
    const store = createTokenBucketStore({ now: clock.now });
    const limit = { capacity: 2, windowMs: ONE_MINUTE };

    store.consume('key', limit);
    clock.advance(10 * ONE_MINUTE);

    expect(store.consume('key', limit)).toEqual({ allowed: true });
    expect(store.consume('key', limit)).toEqual({ allowed: true });
    expect(store.consume('key', limit)).toEqual({
      allowed: false,
      retryAfterSeconds: 30,
    });
  });

  it('drops fully refilled buckets on an explicit sweep', () => {
    const clock = createClock();
    const store = createTokenBucketStore({ now: clock.now });

    store.consume('exhausted', { capacity: 1, windowMs: ONE_MINUTE });
    for (let index = 0; index < 500; index += 1) {
      store.consume('active', { capacity: 1_000, windowMs: 600 * ONE_MINUTE });
    }
    expect(store.size()).toBe(2);

    clock.advance(ONE_MINUTE);
    store.sweep();

    // The one-token bucket is full again and indistinguishable from absent; the
    // large bucket has barely refilled and must stay.
    expect(store.size()).toBe(1);
  });

  it('sweeps automatically at most once a minute', () => {
    const clock = createClock();
    const store = createTokenBucketStore({ now: clock.now });

    store.consume('old', { capacity: 1, windowMs: ONE_MINUTE });
    clock.advance(ONE_MINUTE + 1);

    store.consume('new', { capacity: 1, windowMs: ONE_MINUTE });

    expect(store.size()).toBe(1);
  });

  it('does not sweep before the interval elapses', () => {
    const clock = createClock();
    const store = createTokenBucketStore({ now: clock.now });

    store.consume('old', { capacity: 1, windowMs: ONE_MINUTE });
    clock.advance(ONE_MINUTE - 1);
    store.consume('other', { capacity: 1, windowMs: ONE_MINUTE });

    expect(store.size()).toBe(2);
  });

  it('counts the first request of a fresh bucket from its capacity', () => {
    const store = createTokenBucketStore({ now: () => 0 });

    expect(store.consume('key', { capacity: 1, windowMs: ONE_MINUTE })).toEqual({
      allowed: true,
    });
    expect(store.consume('key', { capacity: 1, windowMs: ONE_MINUTE })).toEqual({
      allowed: false,
      retryAfterSeconds: 60,
    });
  });
});
