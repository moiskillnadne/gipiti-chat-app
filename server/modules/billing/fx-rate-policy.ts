/** A rate that moves by more than this share of the last one is suspicious. */
export const MAX_RATE_CHANGE_RATIO = 0.2;
/** A last rate older than this is replaced even by a suspicious one. */
export const RATE_JUMP_OVERRIDE_AGE_MS = 24 * 60 * 60 * 1000;
/** A stored rate older than this means the refresh has stopped working. */
export const STALE_RATE_AGE_MS = 6 * 60 * 60 * 1000;

export type StoredRate = { rate: number; fetchedAt: Date };

export type RateDecision =
  | "store"
  /** A large jump, taken because the last rate is too old to keep. */
  | "store_with_alert"
  /** A large jump against a recent rate: keep the last good one. */
  | "reject";

/** Whether a fetched rate may replace the last stored one. */
export const decideRate = ({
  newRate,
  previous,
  now,
}: {
  newRate: number;
  previous: StoredRate | null;
  now: Date;
}): RateDecision => {
  if (!previous || previous.rate <= 0) {
    return "store";
  }
  const change = Math.abs(newRate - previous.rate) / previous.rate;
  if (change <= MAX_RATE_CHANGE_RATIO) {
    return "store";
  }

  return now.getTime() - previous.fetchedAt.getTime() >
    RATE_JUMP_OVERRIDE_AGE_MS
    ? "store_with_alert"
    : "reject";
};
