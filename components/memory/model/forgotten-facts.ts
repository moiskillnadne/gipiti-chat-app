/**
 * The facts the user has asked to forget. They stay hidden while the toast can
 * still bring them back, while the request is on its way and after it, so that
 * a stale answer cannot show one again. Ids are never reused.
 */
export type ForgottenFacts = {
  getSnapshot: () => ReadonlySet<string>;
  subscribe: (listener: () => void) => () => void;
  hide: (factId: string) => void;
  restore: (factId: string) => void;
  /** Sends the delete, once per fact; restores it when that fails. */
  send: (factId: string) => Promise<SendOutcome>;
};

export type SendOutcome =
  | { status: "done" | "already_sent" }
  | { status: "failed"; error: unknown };

export const createForgottenFacts = (
  /** Resolves once the fact is gone, rejects with why it is not. */
  deleteFact: (factId: string) => Promise<void>
): ForgottenFacts => {
  let hidden: ReadonlySet<string> = new Set();
  const sent = new Set<string>();
  const listeners = new Set<() => void>();

  const set = (next: ReadonlySet<string>): void => {
    hidden = next;
    for (const listener of listeners) {
      listener();
    }
  };

  const restore = (factId: string): void => {
    set(new Set([...hidden].filter((id) => id !== factId)));
  };

  return {
    getSnapshot: () => hidden,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    hide: (factId) => set(new Set([...hidden, factId])),
    restore,
    send: async (factId) => {
      if (sent.has(factId)) {
        return { status: "already_sent" };
      }
      sent.add(factId);
      try {
        await deleteFact(factId);
      } catch (error) {
        sent.delete(factId);
        restore(factId);
        return { status: "failed", error };
      }
      return { status: "done" };
    },
  };
};
