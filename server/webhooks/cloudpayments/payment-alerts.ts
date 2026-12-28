import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import type { OpsAlertDetails } from "@/server/modules/alerts/ops-alert";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { toTransactionId } from "./handlers/utils";

/** The notifications after which money has moved and must be on our side too. */
export type MoneyWebhookType = "pay" | "recurrent" | "refund";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * `AccountId` is our user id, but an order made by hand in the CloudPayments
 * admin may carry an e-mail there, which must not leave the server.
 */
const toUserId = (accountId: unknown): string | undefined => {
  if (typeof accountId !== "string" || accountId === "") {
    return;
  }
  return UUID_PATTERN.test(accountId) ? accountId : "не id пользователя";
};

/** The ids of a notification; nothing else of the payload is safe to send. */
const readIds = (payload: unknown): OpsAlertDetails => {
  const fields = (payload ?? {}) as Record<string, unknown>;

  return {
    transactionId: toTransactionId(fields.TransactionId),
    paymentTransactionId: toTransactionId(fields.PaymentTransactionId),
    // Recurrent notifications name the subscription, not a transaction.
    recurrentId: typeof fields.Id === "string" ? fields.Id : undefined,
    userId: toUserId(fields.AccountId),
  };
};

/**
 * A payment that was taken (or returned) but that somebody has to finish by
 * hand: the handler answered success, so nothing else would tell.
 */
export const alertPaymentProblem = ({
  problem,
  title,
  transactionId,
  recurrentId,
  userId,
  details,
}: {
  /** A short code of the problem. */
  problem: string;
  /** Russian, one line. */
  title: string;
  transactionId?: string | null;
  /** The CloudPayments subscription: a recurrent notification has no other id. */
  recurrentId?: string;
  userId?: string;
  details?: OpsAlertDetails;
}): void => {
  const safeUserId = toUserId(userId);

  scheduleOpsAlert({
    key: "payment-needs-reconciliation",
    dedupeId: `${problem}:${transactionId ?? recurrentId ?? safeUserId ?? ""}`,
    title,
    message:
      "Речь о деньгах: нужно разобраться вручную. Найдите платёж в кабинете CloudPayments по номеру операции или подписки и сверьте баланс и подписку пользователя.",
    details: {
      problem,
      transactionId,
      recurrentId,
      userId: safeUserId,
      ...details,
    },
  });
};

const DAY_SECONDS = 24 * 60 * 60;

/** Answers that ask for a repeat on purpose, for up to a day. */
const askedAgainForADay = new WeakSet<Response>();

/**
 * For a non-zero answer a handler expects to give to every repeat for a day:
 * the first one alerts, the repeats of that day stay quiet.
 */
export const alertOncePerDay = (response: Response): Response => {
  askedAgainForADay.add(response);
  return response;
};

const alertNotRecorded = (
  type: MoneyWebhookType,
  payload: unknown,
  failure: OpsAlertDetails,
  dedupeSeconds?: number
): void => {
  const ids = readIds(payload);

  scheduleOpsAlert({
    key: "payment-webhook-failed",
    dedupeId: `${type}:${ids.transactionId ?? ids.recurrentId ?? ""}`,
    title: `Уведомление о платеже (${type}) не обработано`,
    message:
      "Деньги у платёжной системы прошли, а у нас могли не записаться. CloudPayments повторит уведомление сам. Найдите платёж в кабинете CloudPayments по номеру операции и проверьте баланс и подписку пользователя.",
    details: { type, ...ids, ...failure },
    dedupeSeconds,
  });
};

/** The `code` of an answer to CloudPayments, read from a copy of it. */
const readAnswerCode = async (response: Response): Promise<number | null> => {
  try {
    const body = (await response.clone().json()) as { code?: unknown };
    return typeof body.code === "number" ? body.code : null;
  } catch {
    return null;
  }
};

/**
 * Runs a money notification and alerts when it is refused or throws. The
 * answer (or the error) goes on exactly as the handler produced it.
 */
export const watchMoneyWebhook = async (
  type: MoneyWebhookType,
  payload: unknown,
  handle: () => Promise<Response> | Response
): Promise<Response> => {
  try {
    const response = await handle();
    const code = await readAnswerCode(response);
    if (code !== null && code !== 0) {
      alertNotRecorded(
        type,
        payload,
        { answerCode: code },
        askedAgainForADay.has(response) ? DAY_SECONDS : undefined
      );
    }
    return response;
  } catch (error) {
    alertNotRecorded(type, payload, describeErrorSafely(error));
    throw error;
  }
};
