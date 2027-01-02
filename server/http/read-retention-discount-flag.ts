import { isRetentionDiscountEnabled } from "@/server/flags";
import { withTimeout } from "@/server/with-timeout";

/** The subscription page asks, so a slow flag service must not hold it. */
export const RETENTION_DISCOUNT_FLAG_TIMEOUT_MS = 1000;

/**
 * Whether the account may be offered the discount for not cancelling. The user
 * is named explicitly: a bearer caller has no cookie for the flag SDK to read.
 * A flag that cannot be read in time counts as off. Never rejects.
 */
export const readRetentionDiscountFlag = async (
  userId: string
): Promise<boolean> => {
  try {
    return await withTimeout(
      isRetentionDiscountEnabled.run({ identify: { user: { id: userId } } }),
      RETENTION_DISCOUNT_FLAG_TIMEOUT_MS
    );
  } catch (error) {
    console.warn("[retention-discount] could not read the flag", {
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return false;
  }
};
