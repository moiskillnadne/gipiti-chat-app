import { REPLAY_WINDOW_MS } from "@/server/modules/payments/payment-intent-policy";
import type { PaymentIntentWithPlan } from "@/server/modules/payments/queries/payment-intent-with-plan";

/** What a client asked an intent for; the body of `POST /payment-intents`. */
export type PaymentIntentRequest =
  | { kind: "subscription"; planCode: string }
  | { kind: "topup"; amountMinor: number };

export type ReplayDecision =
  /** Same body, still payable and made within `REPLAY_WINDOW_MS`: the same intent. */
  | "replay"
  /** The key was used for a different request. */
  | "mismatch"
  /** Same body, but the intent can no longer be paid, or the window has passed. */
  | "spent";

/** Whether the intent can still be paid: stored `pending` and not past its deadline. */
export const isIntentPayable = (
  { intent }: PaymentIntentWithPlan,
  now: Date
): boolean => intent.status === "pending" && intent.expiresAt > now;

const matchesRequest = (
  { intent, plan }: PaymentIntentWithPlan,
  request: PaymentIntentRequest
): boolean => {
  if (intent.kind !== request.kind) {
    return false;
  }

  return request.kind === "subscription"
    ? plan?.code === request.planCode
    : intent.amount === request.amountMinor;
};

/**
 * What to do with a request whose key already has an intent. The body is
 * compared with the row itself (kind, and the plan or the amount), not with a
 * stored hash. A replay is answered with the intent only while it is payable
 * and at most `REPLAY_WINDOW_MS` old. A spent intent is never handed back: for a subscription
 * nothing ties a charge to its intent, so the widget payload of a paid,
 * failed or expired one must not be offered again.
 */
export const decideReplay = ({
  existing,
  request,
  now,
}: {
  existing: PaymentIntentWithPlan;
  request: PaymentIntentRequest;
  now: Date;
}): ReplayDecision => {
  if (!matchesRequest(existing, request)) {
    return "mismatch";
  }

  const isWithinWindow =
    now.getTime() - existing.intent.createdAt.getTime() <= REPLAY_WINDOW_MS;

  return isIntentPayable(existing, now) && isWithinWindow ? "replay" : "spent";
};
