import type { PaymentIntent } from "@/server/db/schema";

export type PaymentFailureCode =
  /** The provider reported that the charge failed (`fail` webhook). */
  | "declined"
  /** The charge succeeded for another amount than the intent's. */
  | "amount_mismatch"
  /** Failed, but the stored reason is missing or not one we know. */
  | "unknown";

const AMOUNT_MISMATCH_PREFIX = "Amount mismatch";
const PROVIDER_REASON_MARKER = "(code:";

/**
 * A code for what `PaymentIntent.failure_reason` holds, which is free text:
 *
 * - the `fail` webhook writes `"<provider reason> (code: <n>)"` -> `declined`;
 * - the `pay` webhook writes `"Amount mismatch: charged X, expected Y"` (and
 *   leaves the intent `pending`) -> `amount_mismatch`.
 *
 * Null for a succeeded or expired intent, whatever its reason column holds (a
 * late payment can succeed an intent the fail webhook marked failed), and for
 * a `pending` one with no reason. A `failed` intent with no reason, or with a
 * text that is neither of the two, is `unknown`: the text itself never leaves
 * the server, it is the provider's wording.
 */
export const toFailureCode = ({
  status,
  failureReason,
}: {
  status: PaymentIntent["status"];
  failureReason: string | null;
}): PaymentFailureCode | null => {
  if (status === "succeeded" || status === "expired") {
    return null;
  }
  if (failureReason?.startsWith(AMOUNT_MISMATCH_PREFIX)) {
    return "amount_mismatch";
  }
  if (failureReason?.includes(PROVIDER_REASON_MARKER)) {
    return "declined";
  }

  return status === "failed" || failureReason ? "unknown" : null;
};
