import { describe, expect, it } from 'vitest';
import { createTurnSerializer } from '../../../src/http/turn-serializer.js';

function deferred<T>(): {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets queued promise callbacks and the serializer's cleanup run. */
async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('turn serializer', () => {
  it('runs tasks with the same key one at a time in arrival order', async () => {
    const serializer = createTurnSerializer();
    const events: string[] = [];
    let active = 0;
    let maxActive = 0;

    const first = deferred<string>();
    const second = deferred<string>();

    const firstRun = serializer.serialize('session_a', async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      events.push('first:start');
      const value = await first.promise;
      events.push('first:end');
      active -= 1;
      return value;
    });
    const secondRun = serializer.serialize('session_a', async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      events.push('second:start');
      const value = await second.promise;
      events.push('second:end');
      active -= 1;
      return value;
    });

    await flush();
    expect(events).toEqual(['first:start']);

    first.resolve('one');
    await flush();
    expect(events).toEqual(['first:start', 'first:end', 'second:start']);

    second.resolve('two');
    await expect(Promise.all([firstRun, secondRun])).resolves.toEqual([
      'one',
      'two',
    ]);
    expect(maxActive).toBe(1);
  });

  it('runs different keys concurrently', async () => {
    const serializer = createTurnSerializer();
    const gate = deferred<void>();
    let active = 0;
    let maxActive = 0;

    const makeTask = async (): Promise<void> => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await gate.promise;
      active -= 1;
    };

    const first = serializer.serialize('session_a', makeTask);
    const second = serializer.serialize('session_b', makeTask);

    await flush();
    expect(maxActive).toBe(2);

    gate.resolve();
    await Promise.all([first, second]);
  });

  it('does not let a rejected task block the next task', async () => {
    const serializer = createTurnSerializer();
    const failure = new Error('turn failed');

    const rejected = serializer.serialize('session_a', async () => {
      throw failure;
    });
    const next = serializer.serialize('session_a', async () => 'recovered');

    await expect(rejected).rejects.toBe(failure);
    await expect(next).resolves.toBe('recovered');
  });

  it('propagates each result to its own caller', async () => {
    const serializer = createTurnSerializer();

    await expect(
      serializer.serialize('session_a', async () => 1),
    ).resolves.toBe(1);
    await expect(
      serializer.serialize('session_a', async () => 2),
    ).resolves.toBe(2);
  });

  it('keeps serializing after a rejection and settles cleanly', async () => {
    const serializer = createTurnSerializer();
    const events: string[] = [];
    let active = 0;
    let maxActive = 0;

    const task = async (label: string): Promise<string> => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      events.push(`${label}:start`);
      await Promise.resolve();
      events.push(`${label}:end`);
      active -= 1;
      return label;
    };

    const failed = serializer.serialize('session_a', async () => {
      await task('failed');
      throw new Error('boom');
    });
    const after = serializer.serialize('session_a', () => task('after'));

    await expect(failed).rejects.toThrow('boom');
    await expect(after).resolves.toBe('after');
    expect(events).toEqual([
      'failed:start',
      'failed:end',
      'after:start',
      'after:end',
    ]);
    expect(maxActive).toBe(1);
  });
});
