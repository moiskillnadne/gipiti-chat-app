import { waitUntil } from "@vercel/functions";

import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { withTimeLimit } from "@/server/modules/alerts/with-time-limit";
import { notifyReferrer } from "@/server/modules/referrals/notify-referrer";
import { reconcilePaymentReferral } from "@/server/modules/referrals/reconcile-payment-referral";

import { toTransactionId } from "./handlers/utils";

/**
 * How long the answer to CloudPayments waits for the reconcile. Kept short: the
 * route has 25 s, and a `pay` that also stops a recurrent at the provider can
 * already take about 20 of them.
 */
export const REFERRAL_HOOK_TIME_LIMIT_MS = 2000;

const isAccepted = async (response: Response): Promise<boolean> => {
  const body = (await response.clone().json()) as { code?: unknown };
  return body.code === 0;
};

const toText = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;

/** Lets work go on after the answer is sent. */
const keepAlive = (work: Promise<unknown>): void => {
  try {
    // Settled, so a late failure is not an unhandled rejection.
    waitUntil(Promise.allSettled([work]));
  } catch {
    // Outside a request there is nothing to keep alive.
  }
};

const reportFailure = (type: "pay" | "refund", error: unknown): void => {
  const failure = describeErrorSafely(error);
  console.error("[referral] webhook reconcile failed", { type, ...failure });
  scheduleOpsAlert({
    key: "referral-reconcile-failed",
    dedupeId: type,
    title: "Реферальный бонус не посчитан после уведомления о платеже",
    message:
      "Платёж обработан как обычно, а бонус по приглашению не начислен или не пересчитан. Крон referral-rewards повторит это в течение часа; если ошибка повторяется, посмотрите его логи.",
    details: { type, ...failure },
  });
};

/**
 * Reconciles, waiting at most the time limit. The reconcile reports its own
 * failure and sends its own email, whether or not anyone still waits for it.
 */
const reconcileWithinLimit = async (
  type: "pay" | "refund",
  reference: Parameters<typeof reconcilePaymentReferral>[0]
): Promise<void> => {
  const reconciling = reconcilePaymentReferral(reference);
  // The email is outside what the answer waits for.
  keepAlive(
    reconciling.then(
      (notice) => (notice ? notifyReferrer(notice) : undefined),
      (error: unknown) => reportFailure(type, error)
    )
  );

  const hasSettled = (): boolean => true;
  const settled = reconciling.then(hasSettled, hasSettled);
  try {
    await withTimeLimit(settled, REFERRAL_HOOK_TIME_LIMIT_MS);
  } catch {
    // Not a failure: the work goes on, and the cron repeats it if it is cut.
    console.warn("[referral] webhook reconcile still running", { type });
  }
};

/**
 * Reconciles the payer's referral after an accepted `pay` or `refund`. It only
 * reads a copy of the answer and never throws: the answer to CloudPayments does
 * not depend on it, and the hourly cron redoes whatever fails here.
 */
export const reconcileReferralAfterWebhook = async (
  type: "pay" | "refund",
  payload: unknown,
  response: Response
): Promise<void> => {
  try {
    if (!(await isAccepted(response))) {
      return;
    }

    const fields = (payload ?? {}) as Record<string, unknown>;
    await reconcileWithinLimit(type, {
      accountId: toText(fields.AccountId),
      paymentTransactionId: toTransactionId(
        type === "refund" ? fields.PaymentTransactionId : fields.TransactionId
      ),
    });
  } catch (error) {
    reportFailure(type, error);
  }
};
