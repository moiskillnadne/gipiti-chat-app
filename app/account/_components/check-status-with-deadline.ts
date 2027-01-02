import type { CheckoutSource } from "@/core/analytics/events";
import { checkStatusOnce, type PollResult } from "./top-up-poll-outcome";

/** A status request that hangs must not leave a screen waiting on it. */
export const STATUS_CHECK_DEADLINE_MS = 10_000;

/**
 * `checkStatusOnce` that gives up after the deadline, or when `signal` aborts;
 * both are read as `unreachable`.
 */
export const checkStatusWithDeadline = async (
  intentId: string,
  source: CheckoutSource,
  signal?: AbortSignal
): Promise<PollResult> => {
  // Not `AbortSignal.any`: Safari has it only since 17.4.
  const controller = new AbortController();
  const abort = (): void => controller.abort();
  const timer = setTimeout(abort, STATUS_CHECK_DEADLINE_MS);
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) {
    abort();
  }

  try {
    return await checkStatusOnce(intentId, source, controller.signal);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
};
