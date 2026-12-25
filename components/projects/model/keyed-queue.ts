export type KeyedQueue = {
  /**
   * Runs the task after the earlier ones of the same key. A task whose intent
   * equals that of the last one still waiting or running is not run again:
   * that is a double click, and it gets the first one's answer.
   */
  run: <Result>(
    key: string,
    intent: string,
    task: () => Promise<Result>,
    /** Called at once, and only for a task that will run. */
    onAccept?: () => void
  ) => Promise<Result>;
  isIdle: () => boolean;
};

type Tail = { intent: string; done: Promise<unknown> };

export const createKeyedQueue = (): KeyedQueue => {
  const tails = new Map<string, Tail>();

  return {
    run: <Result>(
      key: string,
      intent: string,
      task: () => Promise<Result>,
      onAccept?: () => void
    ): Promise<Result> => {
      const previous = tails.get(key);
      if (previous?.intent === intent) {
        return previous.done as Promise<Result>;
      }

      const before = previous
        ? previous.done.catch(() => {
            // Its caller was told; the next one still runs.
          })
        : Promise.resolve();
      const done: Promise<Result> = before.then(task).finally(() => {
        if (tails.get(key)?.done === done) {
          tails.delete(key);
        }
      });
      tails.set(key, { intent, done });
      onAccept?.();

      return done;
    },
    isIdle: () => tails.size === 0,
  };
};
