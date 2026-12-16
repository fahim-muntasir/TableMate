/**
 * Admission control for chat turns.
 *
 * A turn can call the model and several tools, so the process must cap how many
 * turns execute at once and how many may wait. Ordering is still the turn
 * serializer's job: this module only decides whether a turn may be admitted and
 * whether it may occupy an execution slot.
 *
 * Two invariants keep the design safe:
 *  - Slots are acquired *inside* the serialized task, after any same-session
 *    predecessor has finished. Acquiring earlier would let a waiting turn hold a
 *    slot the running turn needs.
 *  - The queue deadline covers the whole wait, including the wait for a slot.
 *    The deadline is checked before a slot is requested and again after a slot is
 *    granted, so an expired request never reaches the agent.
 */
import type { TurnSerializer } from './turn-serializer.js';

export interface ChatQueueLimits {
  /** Turns that may call the model simultaneously. */
  readonly maxConcurrent: number;
  /** Turns that may wait for an execution slot across all sessions. */
  readonly maxQueued: number;
  /** Waiting turns one session may hold behind its own running turn. */
  readonly maxPendingPerSession: number;
  /** Longest a turn may wait before it is shed instead of executed. */
  readonly maxQueueWaitMs: number;
}

export const DEFAULT_CHAT_QUEUE_LIMITS: ChatQueueLimits = {
  maxConcurrent: 4,
  // Worst-case wait is bounded by maxQueued / maxConcurrent * turn duration and
  // is cut off earlier by maxQueueWaitMs.
  maxQueued: 12,
  // One running plus one waiting turn matches the single-composer web UI and
  // keeps one client from filling the global queue on its own.
  maxPendingPerSession: 1,
  // Queue wait plus a turn stays under the 45 s browser chat timeout.
  maxQueueWaitMs: 20_000,
};

export type ChatQueueOutcome<T> =
  | { readonly status: 'ran'; readonly value: T }
  | { readonly status: 'queue_full_session' }
  | { readonly status: 'queue_full_global' }
  | { readonly status: 'queue_timeout' }
  | { readonly status: 'aborted' };

export interface ChatQueueRunOptions {
  /** True once the client has gone away; the agent turn is then skipped. */
  readonly isAborted?: () => boolean;
}

export interface ChatQueue {
  run<T>(
    sessionId: string,
    task: () => Promise<T>,
    options?: ChatQueueRunOptions,
  ): Promise<ChatQueueOutcome<T>>;
}

export interface ChatQueueOptions {
  readonly serialize: TurnSerializer['serialize'];
  readonly limits?: Partial<ChatQueueLimits>;
  readonly now?: () => number;
}

/**
 * Hands out at most `max` slots. A released slot is transferred directly to the
 * next waiter so `active` never dips while a waiter is resuming.
 */
function createSlotLimiter(max: number): {
  acquire(): Promise<void>;
  release(): void;
} {
  let active = 0;
  const waiters: Array<() => void> = [];

  return {
    async acquire() {
      if (active < max) {
        active += 1;
        return;
      }

      await new Promise<void>((resolve) => {
        waiters.push(resolve);
      });
    },
    release() {
      const next = waiters.shift();
      if (next !== undefined) {
        // The slot is handed over; `active` stays the same.
        next();
        return;
      }
      active -= 1;
    },
  };
}

export function createChatQueue(options: ChatQueueOptions): ChatQueue {
  const limits = { ...DEFAULT_CHAT_QUEUE_LIMITS, ...options.limits };
  const now = options.now ?? Date.now;
  const slots = createSlotLimiter(limits.maxConcurrent);

  /** Admitted turns per session: the running one plus any waiting behind it. */
  const inFlightBySession = new Map<string, number>();
  let queuedTotal = 0;

  function releaseSession(sessionId: string): void {
    const remaining = (inFlightBySession.get(sessionId) ?? 1) - 1;
    if (remaining <= 0) {
      inFlightBySession.delete(sessionId);
    } else {
      inFlightBySession.set(sessionId, remaining);
    }
  }

  return {
    async run<T>(
      sessionId: string,
      task: () => Promise<T>,
      runOptions: ChatQueueRunOptions = {},
    ): Promise<ChatQueueOutcome<T>> {
      const isAborted = runOptions.isAborted ?? (() => false);

      // A session may hold one running turn plus `maxPendingPerSession` waiting.
      const inFlight = inFlightBySession.get(sessionId) ?? 0;
      if (inFlight >= limits.maxPendingPerSession + 1) {
        return { status: 'queue_full_session' };
      }
      if (queuedTotal >= limits.maxQueued) {
        return { status: 'queue_full_global' };
      }

      inFlightBySession.set(sessionId, inFlight + 1);
      queuedTotal += 1;
      const enqueuedAt = now();

      return options.serialize(sessionId, async (): Promise<ChatQueueOutcome<T>> => {
        // The turn has left the waiting queue and is about to compete for a slot.
        queuedTotal -= 1;

        try {
          if (isAborted()) {
            return { status: 'aborted' };
          }
          // Time spent behind a same-session predecessor counts against the
          // deadline, so it is checked before a slot is even requested.
          if (now() - enqueuedAt >= limits.maxQueueWaitMs) {
            return { status: 'queue_timeout' };
          }

          await slots.acquire();

          try {
            // Waiting for a slot can also take a long time, so the deadline is
            // rechecked before any agent work happens.
            if (isAborted()) {
              return { status: 'aborted' };
            }
            if (now() - enqueuedAt >= limits.maxQueueWaitMs) {
              return { status: 'queue_timeout' };
            }

            return { status: 'ran', value: await task() };
          } finally {
            slots.release();
          }
        } finally {
          releaseSession(sessionId);
        }
      });
    },
  };
}
