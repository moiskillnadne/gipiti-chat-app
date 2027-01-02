import { isAbortError } from "@/client/shared/api/errors";
import { getRateLimitWaitMs } from "@/client/shared/api/payment-intent";
import { isPaymentSessionExpired } from "./payment-utils";

/** How a followed payment ended. */
export type FollowOutcome =
  | { kind: "succeeded" }
  | { kind: "failed"; failureCode: string | null }
  | { kind: "expired" }
  | { kind: "timed_out" }
  | { kind: "aborted" };

/** The part of a payment's state the loop reads. */
export type FollowedStatus = {
  status: string;
  failureCode: string | null;
};

type FollowPaymentInput = {
  fetchStatus: (
    intentId: string,
    signal?: AbortSignal
  ) => Promise<FollowedStatus>;
  intentId: string;
  /** ISO 8601, the intent's own `expiresAt`: nothing is read from storage. */
  expiresAt: string;
  /** How long to follow before giving up. */
  deadlineMs: number;
  pollIntervalMs: number;
  signal?: AbortSignal;
  /** Called with every status the server reports, known or not. */
  onStatus?: (status: string) => void;
  /** Called with a failed read that is neither an abort nor a 429. */
  onError?: (error: unknown) => void;
  /** Injectable for tests. */
  now?: () => number;
  /** Injectable for tests. */
  pause?: (milliseconds: number, signal?: AbortSignal) => Promise<void>;
};

/**
 * A payment the widget reported as paid can neither "expire" nor "fail": the
 * money may be taken and a late notification still settles it, so it is only
 * unconfirmed. Saying it failed would invite paying twice.
 */
export const readOutcomeAfterWidget = (
  outcome: FollowOutcome,
  isPaidInWidget: boolean
): FollowOutcome =>
  isPaidInWidget && (outcome.kind === "expired" || outcome.kind === "failed")
    ? { kind: "timed_out" }
    : outcome;

/** Waits, and wakes up early when the signal aborts. */
export const abortablePause = (
  milliseconds: number,
  signal?: AbortSignal
): Promise<void> =>
  new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

/**
 * Asks for a payment's state until it ends, the deadline passes or the
 * caller aborts. It reads no storage and touches no UI: the caller maps the
 * outcome. `failed` is not final while the intent has not expired (another
 * card in the same widget may still succeed), so it keeps the loop going and
 * is the outcome only once the intent is over. A status it does not know keeps
 * the loop going; a 429 waits as
 * long as the server asks, but never past the deadline; a failed read is
 * reported through `onError` and retried.
 */
export const followPayment = async ({
  fetchStatus,
  intentId,
  expiresAt,
  deadlineMs,
  pollIntervalMs,
  signal,
  onStatus,
  onError,
  now = Date.now,
  pause = abortablePause,
}: FollowPaymentInput): Promise<FollowOutcome> => {
  const deadline = now() + deadlineMs;
  // The last answer, when it was `failed`.
  let declined: FollowOutcome | null = null;

  while (now() < deadline) {
    if (signal?.aborted) {
      return { kind: "aborted" };
    }
    if (isPaymentSessionExpired(expiresAt, new Date(now()))) {
      return declined ?? { kind: "expired" };
    }

    let waitMs = pollIntervalMs;
    try {
      const answer = await fetchStatus(intentId, signal);
      onStatus?.(answer.status);
      if (answer.status === "succeeded") {
        return { kind: "succeeded" };
      }
      declined =
        answer.status === "failed"
          ? { kind: "failed", failureCode: answer.failureCode }
          : null;
      if (answer.status === "expired") {
        return { kind: "expired" };
      }
    } catch (error) {
      if (isAbortError(error)) {
        return { kind: "aborted" };
      }
      const rateLimitWaitMs = getRateLimitWaitMs(error);
      if (rateLimitWaitMs === null) {
        onError?.(error);
      } else {
        waitMs = rateLimitWaitMs;
      }
    }

    const timeLeft = deadline - now();
    if (timeLeft <= 0) {
      break;
    }
    await pause(Math.min(waitMs, timeLeft), signal);
  }

  return signal?.aborted ? { kind: "aborted" } : { kind: "timed_out" };
};
