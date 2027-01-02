import { and, eq, isNotNull } from "drizzle-orm";
import { type DatabaseExecutor, db } from "@/server/db/connection";
import {
  paymentIntent,
  transaction,
  userSubscription,
} from "@/server/db/schema";
import { findSubscriptions } from "@/server/integrations/cloudpayments/cloudpayments";
import type { CloudPaymentsSubscription } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";

import { canStillCharge, stopRecurrent } from "./recurrent-charges";
import { underUserLock } from "./under-user-lock";

/** A recurrent this recently charged may have a `pay` still on the way. */
const TOO_NEW_MS = 60 * 60 * 1000;
const TIME_ZONE_PATTERN = /(Z|[+-]\d{2}:?\d{2})$/;

const isJustCharged = ({
  LastTransactionDateIso: last,
}: CloudPaymentsSubscription): boolean => {
  if (!last) {
    return false;
  }
  const charged = Date.parse(TIME_ZONE_PATTERN.test(last) ? last : `${last}Z`);

  return !(Date.now() - charged >= TOO_NEW_MS);
};

const idsOf = (list: { id: string | null }[]): string[] =>
  list.flatMap(({ id }) => (id ? [id] : []));

/** The recurrents on the account's rows, and which of them a live row holds. */
const readRows = async (
  userId: string,
  executor: DatabaseExecutor
): Promise<{ named: string[]; held: Set<string> }> => {
  const rows = await executor
    .select({
      id: userSubscription.externalSubscriptionId,
      status: userSubscription.status,
    })
    .from(userSubscription)
    .where(eq(userSubscription.userId, userId));

  return {
    named: idsOf(rows),
    held: new Set(
      idsOf(
        rows.filter(
          ({ status }) => status === "active" || status === "past_due"
        )
      )
    ),
  };
};

/**
 * The recurrents our rows hold now, and every one we ever recorded. The rows
 * are read last: a `pay` committing between the reads must not leave its
 * recurrent known and not held.
 */
const readOurRecurrents = async (
  userId: string
): Promise<{ held: Set<string>; known: Set<string> }> => {
  const intents = await db
    .select({ id: paymentIntent.externalSubscriptionId })
    .from(paymentIntent)
    .where(
      and(
        eq(paymentIntent.userId, userId),
        isNotNull(paymentIntent.externalSubscriptionId)
      )
    );
  const renewals = await db
    .select({ id: transaction.referenceId })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.type, "subscription_renewal")
      )
    );
  const { named, held } = await readRows(userId, db);

  return {
    held,
    known: new Set([...named, ...idsOf(intents), ...idsOf(renewals)]),
  };
};

const NOT_HELD_MESSAGE =
  "Речь о деньгах: у пользователя есть автосписание, которого не держит ни одна живая подписка. Проверьте его в кабинете CloudPayments.";

/** We cannot tell an unknown recurrent from one just paid for. */
const UNKNOWN_MESSAGE =
  "Речь о деньгах: проверьте автосписание в кабинете CloudPayments. Если пользователь только что оплатил, уведомление об оплате может быть ещё в пути, и тогда отключать ничего не нужно.";

const alertStray = (
  userId: string,
  recurrentId: string,
  title: string,
  message: string = NOT_HELD_MESSAGE
): void => {
  console.error(`[Subscription:Discount] ${title}`, { userId, recurrentId });
  scheduleOpsAlert({
    key: "discount-stray-recurrent",
    dedupeId: recurrentId,
    title,
    message,
    details: { userId, recurrentId },
  });
};

/**
 * Stop the account's recurrents that still charge while no live subscription of
 * ours holds them: a change of amount may have brought back a cancelled one and
 * the process died before it looked again. Only one we recorded is ever
 * stopped. Throws when the provider did not tell or did not stop.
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
    if (!known.has(recurrent.Id)) {
      alertStray(
        userId,
        recurrent.Id,
        "Автосписание, которого нет в наших записях: проверьте",
        UNKNOWN_MESSAGE
      );
      continue;
    }
    if (isJustCharged(recurrent)) {
      alertStray(
        userId,
        recurrent.Id,
        "Лишнее автосписание с недавним списанием: проверьте",
        UNKNOWN_MESSAGE
      );
      continue;
    }
    // Earlier stops take time: look again right before this one.
    const current = await underUserLock(
      userId,
      async (tx) => await readRows(userId, tx)
    );
    if (current.held.has(recurrent.Id)) {
      continue;
    }

    await stopRecurrent(recurrent.Id);
    alertStray(userId, recurrent.Id, "Отключили лишнее автосписание");
  }
};
