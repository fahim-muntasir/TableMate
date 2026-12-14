export interface TurnSerializer {
  /**
   * Runs tasks with the same key one at a time in arrival order. Different keys
   * stay independent. A failed task does not block the queue behind it.
   */
  serialize<T>(key: string, task: () => Promise<T>): Promise<T>;
}

/**
 * Per-session FIFO queue for HTTP turns. This adapts the Telegram message
 * handler's serialization pattern without coupling the HTTP adapter to the
 * Telegram module or the session store.
 */
export function createTurnSerializer(): TurnSerializer {
  const queues = new Map<string, Promise<void>>();

  return {
    serialize(key, task) {
      const previous = queues.get(key) ?? Promise.resolve();
      const result = previous.then(task, task);
      const tail = result.then(
        () => undefined,
        () => undefined,
      );

      queues.set(key, tail);
      void tail.then(() => {
        if (queues.get(key) === tail) {
          queues.delete(key);
        }
      });

      return result;
    },
  };
}
