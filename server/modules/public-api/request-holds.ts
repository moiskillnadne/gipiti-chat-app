/** What a paid request holds while it runs: a slice of the balance and a slot. */
export type RequestHolds = {
  /** Releases the budget hold, then the turn slot. Once; never rejects. */
  release: () => Promise<void>;
};

type Releasable = { release: () => Promise<void> };

/**
 * Both holds behind one idempotent `release`. The order matters: the budget
 * goes first, after the charge was written, so the money is never counted as
 * both held and charged for a moment the other way round; the slot goes last.
 * A failed release is logged by the holds themselves and never stops the
 * other one (both also expire with their TTL).
 */
export const createRequestHolds = ({
  budget,
  slot,
}: {
  budget: Releasable;
  slot: Releasable;
}): RequestHolds => {
  let releasing: Promise<void> | undefined;

  const releaseSafely = async (hold: Releasable): Promise<void> => {
    try {
      await hold.release();
    } catch (error) {
      console.error("[public-api] release failed", {
        error: error instanceof Error ? error.name : "unknown error",
      });
    }
  };

  return {
    release: () => {
      releasing ??= (async () => {
        await releaseSafely(budget);
        await releaseSafely(slot);
      })();

      return releasing;
    },
  };
};
