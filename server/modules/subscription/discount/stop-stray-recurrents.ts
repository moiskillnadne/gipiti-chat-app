import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/server/db/connection";
import {
  paymentIntent,
  transaction,
  userSubscription,
} from "@/server/db/schema";
import { findSubscriptions } from "@/server/integrations/cloudpayments/cloudpayments";
import type { CloudPaymentsSubscription } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";

import { canStillCharge, stopRecurrent } from "./recurrent-charges";

/** A recurrent this recently charged may not be in our tables yet. */
const TOO_NEW_MS = 60 * 60 * 1000;
const TIME_ZONE_PATTERN = /(Z|[+-]\d{2}:?\d{2})$/;

/**
 * Whether a recurrent we know nothing of may have just been made by a purchase
 * or a resume.
 */
const mayBeNew = (recurrent: CloudPaymentsSubscription): boolean => {
  const last = recurrent.LastTransactionDateIso;
  if (recurrent.SuccessfulTransactionsNumber === 0 || !last) {
    return true;
  }
  const charged = Date.parse(TIME_ZONE_PATTERN.test(last) ? last : `${last}Z`);

  return !(Date.now() - charged >= TOO_NEW_MS);
};

/** The recurrents our rows hold now, and every one they ever named. */
const readOurRecurrents = async (
  userId: string
): Promise<{ held: Set<string>; known: Set<string> }> => {
  const [rows, intents, renewals] = await Promise.all([
    db
      .select({
        id: userSubscription.externalSubscriptionId,
        status: userSubscription.status,
      })
      .from(userSubscription)
      .where(eq(userSubscription.userId, userId)),
    db
      .select({ id: paymentIntent.externalSubscriptionId })
      .from(paymentIntent)
      .where(
        and(
          eq(paymentIntent.userId, userId),
          isNotNull(paymentIntent.externalSubscriptionId)
        )
      ),
    db
      .select({ id: transaction.referenceId })
      .from(transaction)
      .where(
        and(
          eq(transaction.userId, userId),
          eq(transaction.type, "subscription_renewal")
        )
      ),
  ]);
  const idsOf = (list: { id: string | null }[]): string[] =>
    list.flatMap(({ id }) => (id ? [id] : []));

  return {
    held: new Set(
      idsOf(
        rows.filter(
          ({ status }) => status === "active" || status === "past_due"
        )
      )
    ),
    known: new Set(idsOf([...rows, ...intents, ...renewals])),
  };
};

const alertStray = (
  userId: string,
  recurrentId: string,
  title: string
): void => {
  console.error(`[Subscription:Discount] ${title}`, { userId, recurrentId });
  scheduleOpsAlert({
    key: "discount-stray-recurrent",
    dedupeId: recurrentId,
    title,
    message:
      "Речь о деньгах: у пользователя есть автосписание, которого не держит ни одна живая подписка. Проверьте его в кабинете CloudPayments.",
    details: { userId, recurrentId },
  });
};

/**
 * Stop the account's recurrents that still charge while no live subscription of
 * ours holds them: a change of amount may have brought back a cancelled one and
 * the process died before it looked again. Throws when the provider did not
 * tell or did not stop.
 */
export const stopStrayRecurrents = async (userId: string): Promise<void> => {
  const listed = await findSubscriptions(userId);
  if (!(listed.Success && Array.isArray(listed.Model))) {
    throw new Error("Recurrents of the account not listed");
  }

  const charging = listed.Model.filter(canStillCharge);
  if (charging.length === 0) {
    return;
  }

  // Read after the list, so that a recurrent attached meanwhile is seen.
  const { held, known } = await readOurRecurrents(userId);

  for (const recurrent of charging) {
    if (held.has(recurrent.Id)) {
      continue;
    }
    if (!known.has(recurrent.Id) && mayBeNew(recurrent)) {
      alertStray(
        userId,
        recurrent.Id,
        "Неизвестное автосписание: проверьте его"
      );
      continue;
    }

    await stopRecurrent(recurrent.Id);
    alertStray(userId, recurrent.Id, "Отключили лишнее автосписание");
  }
};
