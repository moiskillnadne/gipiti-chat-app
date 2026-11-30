import { ORPCError } from "@orpc/client";

import { isNetworkFailure } from "@/client/shared/api/errors";
import { api } from "@/client/shared/api/orpc-client";
import type {
  PaymentIntentDto,
  PaymentIntentStatusDto,
} from "@/client/shared/api/types";

/**
 * How often a payment is polled. The status limit is 120 per minute per
 * account and tabs and devices share it, so this is deliberately slow.
 */
export const PAYMENT_POLL_INTERVAL_MS = 2000;

/** The wait after a 429 that names no time. */
const DEFAULT_RETRY_AFTER_MS = 2000;

/** A longer wait than this is not honoured: the poll has its own deadline. */
const MAX_RETRY_AFTER_MS = 30_000;

/** A request whose answer was lost is repeated once, with the same key, after this. */
const LOST_ANSWER_RETRY_DELAY_MS = 1500;

export type PaymentIntentRequest =
  | { kind: "subscription"; planCode: string }
  | { kind: "topup"; amountMinor: number };

const FALLBACK_KEY_BYTES = 16;

/**
 * A fresh key for one click, as the API requires (16 to 128 of `A-Z a-z 0-9
 * _ -`): a UUID, or 32 hex characters from `getRandomValues` where
 * `randomUUID` does not exist (Safari before 15.4, an insecure context).
 */
export const createIdempotencyKey = (): string => {
  if (typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(FALLBACK_KEY_BYTES));

  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
    ""
  );
};

const wait = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

/**
 * Starts a payment. `idempotencyKey` is one per click. The same call is made
 * again, with the same key, only when the request never reached the server
 * (a network failure), once and a moment later: the server answers a replay
 * with the intent it already made, so a lost answer cannot charge twice.
 * Every other failure is thrown as it came.
 */
export const startPaymentIntent = async (
  request: PaymentIntentRequest,
  idempotencyKey: string
): Promise<PaymentIntentDto> => {
  const send = (): Promise<PaymentIntentDto> =>
    api.paymentIntents.create({
      headers: { "idempotency-key": idempotencyKey },
      body: request,
    });

  try {
    return await send();
  } catch (error) {
    if (!isNetworkFailure(error)) {
      throw error;
    }
    await wait(LOST_ANSWER_RETRY_DELAY_MS);

    return await send();
  }
};

/** One read of a payment's state. */
export const fetchPaymentIntentStatus = (
  intentId: string,
  signal?: AbortSignal
): Promise<PaymentIntentStatusDto> =>
  api.paymentIntents.get({ intentId }, { signal });

/**
 * How long to wait before asking again after a 429: `data.retryAfterSeconds`
 * when the server named it (at least one poll interval, at most
 * `MAX_RETRY_AFTER_MS`), a short default otherwise. Null when the error is
 * not a 429.
 */
export const getRateLimitWaitMs = (error: unknown): number | null => {
  if (!(error instanceof ORPCError) || error.code !== "TOO_MANY_REQUESTS") {
    return null;
  }
  const { data } = error;
  const seconds =
    typeof data === "object" && data !== null && "retryAfterSeconds" in data
      ? data.retryAfterSeconds
      : undefined;
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
    return DEFAULT_RETRY_AFTER_MS;
  }

  return Math.min(
    Math.max(seconds * 1000, PAYMENT_POLL_INTERVAL_MS),
    MAX_RETRY_AFTER_MS
  );
};
