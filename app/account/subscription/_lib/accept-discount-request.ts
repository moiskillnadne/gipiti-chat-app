import { isApiError } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import type { SubscriptionDto } from "@/client/shared/api/types";

/** Longer than the route's own limit of 60 s. */
export const ACCEPT_TIMEOUT_MS = 65_000;

export type AcceptResult =
  | {
      kind: "accepted";
      /** This request switched it on, not an earlier one. */
      isNew: boolean;
      discount: SubscriptionDto["discount"];
    }
  /** `subscription` is as the server saw it just now; null when not told. */
  | { kind: "refused"; subscription: SubscriptionDto | null }
  /** Whether the discount is on is not known; asking again is safe. */
  | { kind: "no_answer" };

export const toAcceptResult = ({
  outcome,
  subscription,
}: {
  outcome: string;
  subscription: SubscriptionDto | null;
}): AcceptResult => {
  if (outcome === "accepted" || outcome === "already_accepted") {
    return {
      kind: "accepted",
      isNew: outcome === "accepted",
      discount: subscription?.discount ?? null,
    };
  }

  const isRefused = outcome === "not_eligible" || outcome === "declined";
  // A discount still pending may yet be applied: nothing can be said of it.
  return isRefused && subscription?.discount?.status !== "pending"
    ? { kind: "refused", subscription }
    : { kind: "no_answer" };
};

/**
 * A 4xx means the request changed nothing. After an attempt with no answer
 * that says nothing about the earlier one.
 */
export const toFailedResult = (
  error: unknown,
  wasUnanswered: boolean
): AcceptResult =>
  !wasUnanswered && isApiError(error) && error.status < 500
    ? { kind: "refused", subscription: null }
    : { kind: "no_answer" };

export const requestDiscount = async (
  wasUnanswered: boolean
): Promise<AcceptResult> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ACCEPT_TIMEOUT_MS);

  try {
    return toAcceptResult(
      await api.me.subscription.acceptDiscount(undefined, {
        signal: controller.signal,
      })
    );
  } catch (error) {
    return toFailedResult(error, wasUnanswered);
  } finally {
    clearTimeout(timer);
  }
};
