import { describe, expect, it } from 'vitest';
import { createChatQueue } from '../../../src/http/chat-queue.js';
import { createTurnSerializer } from '../../../src/http/turn-serializer.js';

function deferred<T>(): {
  readonly promise: Promise<T>;
  resolve(value: T): void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Lets queued promise callbacks and the serializer's cleanup run. */
async function flush(): Promise<void> {
  for (let index = 0; index < 12; index += 1) {
    await Promise.resolve();
  }
}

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

function createQueue(limits: Parameters<typeof createChatQueue>[0]['limits'], now: () => number) {
  return createChatQueue({
    serialize: createTurnSerializer().serialize,
    now,
    ...(limits === undefined ? {} : { limits }),
  });
}

describe('chat queue admission', () => {
  it('runs an admitted turn and returns its value', async () => {
    const queue = createQueue({}, () => 0);

    await expect(queue.run('s1', async () => 'reply')).resolves.toEqual({
      status: 'ran',
      value: 'reply',
    });
  });

  it('caps simultaneous turns at maxConcurrent', async () => {
    const clock = createClock();
    const queue = createQueue({ maxConcurrent: 1, maxQueued: 4 }, clock.now);
    const gate = deferred<void>();
    const events: string[] = [];

    const first = queue.run('s1', async () => {
      events.push('first');
      await gate.promise;
      return 'first';
    });
    const second = queue.run('s2', async () => {
      events.push('second');
      return 'second';
    });

    await flush();
    expect(events).toEqual(['first']);

    gate.resolve();
    await expect(first).resolves.toEqual({ status: 'ran', value: 'first' });
    await expect(second).resolves.toEqual({ status: 'ran', value: 'second' });
    expect(events).toEqual(['first', 'second']);
  });

  it('keeps same-session turns in arrival order', async () => {
    const queue = createQueue({ maxConcurrent: 2, maxQueued: 4 }, () => 0);
    const gate = deferred<void>();
    const events: string[] = [];

    const first = queue.run('s1', async () => {
      events.push('first');
      await gate.promise;
      return 'first';
    });
    const second = queue.run('s1', async () => {
      events.push('second');
      return 'second';
    });

    await flush();
    expect(events).toEqual(['first']);

    gate.resolve();
    await first;
    await second;
    expect(events).toEqual(['first', 'second']);
  });

  it('runs different sessions concurrently when slots allow it', async () => {
    const queue = createQueue({ maxConcurrent: 2, maxQueued: 4 }, () => 0);
    const gate = deferred<void>();
    let active = 0;
    let maxActive = 0;

    async function task(): Promise<void> {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await gate.promise;
      active -= 1;
    }

    const first = queue.run('s1', task);
    const second = queue.run('s2', task);

    await flush();
    expect(maxActive).toBe(2);

    gate.resolve();
    await first;
    await second;
  });

  it('rejects a second waiting turn for one session', async () => {
    const queue = createQueue(
      { maxConcurrent: 1, maxQueued: 4, maxPendingPerSession: 1 },
      () => 0,
    );
    const gate = deferred<void>();

    const running = queue.run('s1', async () => {
      await gate.promise;
      return 'running';
    });
    const waiting = queue.run('s1', async () => 'waiting');
    const third = queue.run('s1', async () => 'third');

    await expect(third).resolves.toEqual({ status: 'queue_full_session' });
    // The first turn is still the one that has to finish first.
    await flush();
    gate.resolve();
    await expect(running).resolves.toEqual({ status: 'ran', value: 'running' });
    await expect(waiting).resolves.toEqual({ status: 'ran', value: 'waiting' });
  });

  it('rejects new turns when the global queue is full', async () => {
    const clock = createClock();
    const queue = createQueue(
      { maxConcurrent: 1, maxQueued: 1 },
      clock.now,
    );
    const gate = deferred<void>();

    const running = queue.run('s1', async () => {
      await gate.promise;
      return 'running';
    });
    // Let the first turn leave the waiting queue and take the only slot.
    await flush();
    const waiting = queue.run('s2', async () => 'waiting');
    const overflow = queue.run('s3', async () => 'overflow');

    await expect(overflow).resolves.toEqual({ status: 'queue_full_global' });

    gate.resolve();
    await running;
    await expect(waiting).resolves.toEqual({ status: 'ran', value: 'waiting' });
  });

  it('sheds a turn whose deadline passed while waiting for its session', async () => {
    const clock = createClock();
    const queue = createQueue(
      { maxConcurrent: 1, maxQueued: 4, maxQueueWaitMs: 1_000 },
      clock.now,
    );
    const gate = deferred<void>();
    let secondRan = false;

    const running = queue.run('s1', async () => {
      await gate.promise;
      return 'running';
    });
    const expired = queue.run('s1', async () => {
      secondRan = true;
      return 'expired';
    });

    await flush();
    clock.advance(2_000);
    gate.resolve();

    await running;
    await expect(expired).resolves.toEqual({ status: 'queue_timeout' });
    expect(secondRan).toBe(false);
  });

  it('rechecks the deadline after a slot is granted', async () => {
    const clock = createClock();
    const queue = createQueue(
      { maxConcurrent: 2, maxQueued: 4, maxQueueWaitMs: 1_000 },
      clock.now,
    );
    const firstGate = deferred<void>();
    const secondGate = deferred<void>();
    let expiredRan = false;

    const first = queue.run('s1', async () => {
      await firstGate.promise;
      return 'first';
    });
    const second = queue.run('s2', async () => {
      await secondGate.promise;
      return 'second';
    });
    const expired = queue.run('s3', async () => {
      expiredRan = true;
      return 'expired';
    });

    // Both slots are busy and the third turn has passed its pre-slot check.
    await flush();
    clock.advance(2_000);

    firstGate.resolve();
    await first;

    await expect(expired).resolves.toEqual({ status: 'queue_timeout' });
    expect(expiredRan).toBe(false);

    secondGate.resolve();
    await second;
  });

  it('skips the agent turn when the client has gone away', async () => {
    const queue = createQueue({}, () => 0);
    let ran = false;

    const outcome = await queue.run(
      's1',
      async () => {
        ran = true;
        return 'reply';
      },
      { isAborted: () => true },
    );

    expect(outcome).toEqual({ status: 'aborted' });
    expect(ran).toBe(false);
  });

  it('releases the slot and session when a turn is aborted after a slot is granted', async () => {
    const queue = createQueue({ maxConcurrent: 1, maxQueued: 4 }, () => 0);
    const gate = deferred<void>();
    let ran = false;
    let abortChecks = 0;

    const running = queue.run('s1', async () => {
      await gate.promise;
      return 'running';
    });
    await flush();

    // The first check (before the slot is requested) allows the turn; the
    // second check (after the slot is granted) reports the client is gone.
    const waiting = queue.run('s2', async () => {
      ran = true;
      return 'never';
    }, { isAborted: () => (abortChecks += 1) > 1 });

    gate.resolve();
    await running;

    await expect(waiting).resolves.toEqual({ status: 'aborted' });
    expect(ran).toBe(false);

    // The released slot is usable again by an unrelated session.
    await expect(queue.run('s3', async () => 'next')).resolves.toEqual({
      status: 'ran',
      value: 'next',
    });
  });

  it('releases the slot and the session when a turn fails', async () => {
    const queue = createQueue({ maxConcurrent: 1, maxQueued: 2 }, () => 0);

    await expect(
      queue.run('s1', async () => {
        throw new Error('turn failed');
      }),
    ).rejects.toThrow('turn failed');

    await expect(queue.run('s1', async () => 'recovered')).resolves.toEqual({
      status: 'ran',
      value: 'recovered',
    });
  });

  it('does not leak queue capacity after a rejected admission', async () => {
    const queue = createQueue(
      { maxConcurrent: 1, maxQueued: 1 },
      () => 0,
    );
    const gate = deferred<void>();

    const running = queue.run('s1', async () => {
      await gate.promise;
      return 'running';
    });
    await flush();
    const waiting = queue.run('s2', async () => 'waiting');
    await queue.run('s3', async () => 'overflow');

    gate.resolve();
    await running;
    await waiting;

    // Both admitted turns left the queue, so a later turn is admitted again.
    await expect(queue.run('s4', async () => 'later')).resolves.toEqual({
      status: 'ran',
      value: 'later',
    });
  });
});
