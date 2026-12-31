import { isRolledBackByServer } from "@/server/db/server-rejected-error";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { withTimeLimit } from "@/server/modules/alerts/with-time-limit";
import { chargeUsage } from "./balance";

type ChargeUsageArgs = Parameters<typeof chargeUsage>[0];

/** How long to wait before the one retry of a charge the database rolled back. */
export const CHAT_CHARGE_RETRY_DELAY_MS = 500;

/** What is needed to charge or forgive a turn by hand. */
const toChargeFacts = (args: ChargeUsageArgs, label: string) => ({
  userId: args.userId,
  chatId: args.chatId,
  messageId: args.messageId,
  modelId: args.modelId,
  usdCost: args.usdCost,
  label,
});

const attemptCharge = async (
  args: ChargeUsageArgs,
  label: string,
  attempt: number
): Promise<{ error: unknown } | null> => {
  try {
    const result = await chargeUsage(args);
    if (!result && args.usdCost > 0) {
      // No balance row, no FX rate (alerted inside) or too little to charge.
      console.warn("[chat-charge] nothing was charged", {
        ...toChargeFacts(args, label),
        attempt,
      });
    }
    return null;
  } catch (error) {
    console.error("[chat-charge] failed to charge", {
      ...toChargeFacts(args, label),
      attempt,
      ...describeErrorSafely(error),
      error,
    });
    return { error };
  }
};

/** The alert waits no longer than this for the answer. */
const DELETED_READ_LIMIT_MS = 1500;

const readIsDeleted = async (userId: string): Promise<boolean> => {
  // Loaded here: this module is imported by the chat tools, which must not
  // need the database just to be loaded.
  const [{ db }, { isAccountDeleted }] = await Promise.all([
    import("@/server/db/connection"),
    import("@/server/modules/users/queries/is-account-deleted"),
  ]);

  return await isAccountDeleted(userId, db);
};

/**
 * A turn that outlived its account fails on the deleted chat, and there is
 * nobody to charge by hand. False, so the alert goes out, when that cannot be
 * read in time.
 */
const isChargeOfDeletedAccount = async (userId: string): Promise<boolean> => {
  try {
    return await withTimeLimit(readIsDeleted(userId), DELETED_READ_LIMIT_MS);
  } catch {
    return false;
  }
};

/**
 * Charge a provider USD cost to the user's balance without ever throwing: a
 * billing hiccup must never break the user's stream or take away a result. A charge the database
 * itself rolled back is tried once more. Any other failure is not retried,
 * because the first attempt may have committed. A charge that is lost is
 * reported to the owner.
 */
export async function chargeUsageSafe(
  args: ChargeUsageArgs,
  label = "usage"
): Promise<void> {
  let failure = await attemptCharge(args, label, 1);
  let attempts = 1;

  if (failure && isRolledBackByServer(failure.error)) {
    await new Promise((resolve) =>
      setTimeout(resolve, CHAT_CHARGE_RETRY_DELAY_MS)
    );
    failure = await attemptCharge(args, label, 2);
    attempts = 2;
  }

  if (!failure || (await isChargeOfDeletedAccount(args.userId))) {
    return;
  }

  const isRolledBack = isRolledBackByServer(failure.error);
  scheduleOpsAlert({
    key: "chat-charge-failed",
    // Every lost charge is its own case, even at the same price in one chat.
    dedupeId: crypto.randomUUID(),
    title: "Не списались деньги за ответ в чате",
    message: isRolledBack
      ? "Пользователь получил результат, а деньги не списаны. Спишите вручную в базе или простите."
      : "Неизвестно, прошло ли списание. Сначала проверьте таблицу Transaction этого пользователя, и только потом списывайте вручную.",
    details: {
      ...toChargeFacts(args, label),
      attempts,
      ...describeErrorSafely(failure.error),
    },
  });
}
