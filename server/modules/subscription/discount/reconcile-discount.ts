/** What the hourly job does with one unfinished discount. */
import { and, eq, inArray, ne } from "drizzle-orm";
import { minorToMajorUnits } from "@/lib/billing/money";
import { db } from "@/server/db/connection";
import {
  type SubscriptionDiscount,
  subscriptionDiscount,
  type UserSubscription,
  userSubscription,
} from "@/server/db/schema";
import { getSubscription } from "@/server/integrations/cloudpayments/cloudpayments";
import type { CloudPaymentsSubscription } from "@/server/integrations/cloudpayments/cloudpayments-types";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import { priceForCurrency } from "@/server/modules/billing/subscriptions";

import { changeRecurrentAmount } from "./change-recurrent-amount";
import { canStillCharge, isWanted, stopRecurrent } from "./recurrent-charges";
import { stopStrayRecurrents } from "./stop-stray-recurrents";
import { underUserLock } from "./under-user-lock";
import {
  activatePendingDiscount,
  deletePendingDiscount,
  setDiscountStatus,
} from "./write-discount";

/** An attempt younger than this may still be on its way. */
export const PENDING_MIN_AGE_MS = 5 * 60 * 1000;

export type UnfinishedDiscount = {
  discount: SubscriptionDiscount;
  row: UserSubscription;
};

type LiveDiscount = UnfinishedDiscount & {
  externalSubscriptionId: string;
  /** The catalog and the discounted price, in major units. */
  fullAmount: number;
  discountedAmount: number;
  fullPriceMinor: number;
};

const readRecurrent = async (
  externalSubscriptionId: string
): Promise<CloudPaymentsSubscription> => {
  const current = await getSubscription(externalSubscriptionId);
  if (!current.Success) {
    throw new Error(`Recurrent ${externalSubscriptionId} not read`);
  }

  return current.Model;
};

const isHeldByAnotherLiveRow = async (
  row: UserSubscription,
  externalSubscriptionId: string
): Promise<boolean> => {
  const [other] = await db
    .select({ id: userSubscription.id })
    .from(userSubscription)
    .where(
      and(
        eq(userSubscription.externalSubscriptionId, externalSubscriptionId),
        ne(userSubscription.id, row.id),
        inArray(userSubscription.status, ["active", "past_due"])
      )
    )
    .limit(1);

  return other !== undefined;
};

/** The discount and its subscription as they are now. */
const readCurrent = async ({
  discount,
}: UnfinishedDiscount): Promise<UnfinishedDiscount | undefined> =>
  await underUserLock(discount.userId, async (tx) => {
    const [current] = await tx
      .select({ discount: subscriptionDiscount, row: userSubscription })
      .from(subscriptionDiscount)
      .innerJoin(
        userSubscription,
        eq(subscriptionDiscount.userSubscriptionId, userSubscription.id)
      )
      .where(eq(subscriptionDiscount.id, discount.id))
      .limit(1);

    return current;
  });

const readRowNow = async (
  row: UserSubscription
): Promise<UserSubscription | undefined> =>
  await underUserLock(row.userId, async (tx) => {
    const [current] = await tx
      .select()
      .from(userSubscription)
      .where(eq(userSubscription.id, row.id))
      .limit(1);

    return current;
  });

/**
 * The subscription is closed or cancelled: its recurrent must not charge.
 * False when the row turned out to want it after all.
 */
const ensureNotCharging = async (row: UserSubscription): Promise<boolean> => {
  const externalId = row.externalSubscriptionId;
  if (!externalId || (await isHeldByAnotherLiveRow(row, externalId))) {
    return true;
  }
  if (!canStillCharge(await readRecurrent(externalId))) {
    return true;
  }
  // A resume may have kept this recurrent while it was being read.
  if (isWanted(await readRowNow(row), externalId)) {
    return false;
  }

  await stopRecurrent(externalId);

  if (isWanted(await readRowNow(row), externalId)) {
    console.error("[Subscription:Discount] stopped a recurrent wanted again", {
      userId: row.userId,
      externalSubscriptionId: externalId,
    });
    scheduleOpsAlert({
      key: "discount-stopped-wanted-recurrent",
      dedupeId: externalId,
      title: "Отключили автосписание возобновлённой подписки",
      message:
        "Речь о деньгах: подписку возобновили, пока мы отключали её автосписание. Проверьте его в кабинете CloudPayments.",
      details: { userId: row.userId, recurrentId: externalId },
    });
    return false;
  }

  return true;
};

const change = async (
  { discount, row, externalSubscriptionId }: LiveDiscount,
  amountMinor: number
): ReturnType<typeof changeRecurrentAmount> =>
  await changeRecurrentAmount({
    userId: discount.userId,
    userSubscriptionId: row.id,
    externalSubscriptionId,
    amountMinor,
  });

/**
 * An account that has had no discounted charge keeps its one discount. Throws
 * when the row stays, so that the run counts it.
 */
const forget = async ({
  discount,
  externalSubscriptionId,
}: LiveDiscount): Promise<void> => {
  const isForgotten =
    discount.usedCharges === 0 &&
    (await deletePendingDiscount(discount, externalSubscriptionId));

  if (!isForgotten) {
    throw new Error(
      `Pending discount kept, ${discount.usedCharges} charges used`
    );
  }
};

const settlePending = async (live: LiveDiscount): Promise<void> => {
  const { discount, externalSubscriptionId } = live;
  const recurrent = await readRecurrent(externalSubscriptionId);

  if (!canStillCharge(recurrent)) {
    // With charges used the row is settled when the subscription closes.
    if (discount.usedCharges === 0) {
      await forget(live);
    }
    return;
  }
  if (recurrent.Amount === live.discountedAmount) {
    await activatePendingDiscount(discount.userId, discount.id);
    return;
  }
  // A `PastDue` one is left to recover or to end.
  if (recurrent.Status !== "Active") {
    return;
  }

  const result = await change(live, discount.discountedPriceMinor);
  if (result === "applied") {
    await activatePendingDiscount(discount.userId, discount.id);
    return;
  }
  if (result === "refused") {
    const fresh = await readRecurrent(externalSubscriptionId);
    if (fresh.Amount === live.fullAmount) {
      await forget(live);
      return;
    }
  }
  if (result === "refused" || result === "unknown") {
    throw new Error(`Discounted amount not set: ${result}`);
  }
};

/**
 * `finished` only when a plain read shows the catalog price, so one run lies
 * between the update and the end, in which whatever crossed it shows.
 */
const settleRestoring = async (live: LiveDiscount): Promise<void> => {
  const recurrent = await readRecurrent(live.externalSubscriptionId);

  if (recurrent.Amount === live.fullAmount) {
    await setDiscountStatus(live.discount, "finished");
    return;
  }
  if (recurrent.Status !== "Active") {
    return;
  }

  const result = await change(live, live.fullPriceMinor);
  if (result === "refused" || result === "unknown") {
    throw new Error(`Catalog amount not restored: ${result}`);
  }
};

const readLiveDiscount = async ({
  discount,
  row,
}: UnfinishedDiscount): Promise<LiveDiscount | null> => {
  const { externalSubscriptionId } = row;
  if (!externalSubscriptionId) {
    return null;
  }

  const [fullPriceMinor, minorUnits] = await Promise.all([
    priceForCurrency(row.subscriptionId, row.currencyCode),
    getMinorUnits(row.currencyCode),
  ]);
  if (fullPriceMinor === null) {
    throw new Error(`No price for subscription ${row.subscriptionId}`);
  }

  return {
    discount,
    row,
    externalSubscriptionId,
    fullPriceMinor,
    fullAmount: minorToMajorUnits(fullPriceMinor, minorUnits),
    discountedAmount: minorToMajorUnits(
      discount.discountedPriceMinor,
      minorUnits
    ),
  };
};

/**
 * Bring one discount and the provider in step. Safe beside an accept, a cancel,
 * a charge or another run: every write depends on what was read. Throws when
 * something was left undone.
 */
export const reconcileDiscount = async (
  listed: UnfinishedDiscount,
  now: Date
): Promise<void> => {
  await stopStrayRecurrents(listed.discount.userId);

  // The run is long and the list old: act on what is there now.
  const unfinished = await readCurrent(listed);
  if (!unfinished || unfinished.discount.status === "finished") {
    return;
  }
  const { discount, row } = unfinished;

  if (row.status === "cancelled" || row.status === "expired") {
    if (await ensureNotCharging(row)) {
      await setDiscountStatus(discount, "finished");
    }
    return;
  }
  // The discount stays, also `pending`: a resume gives it.
  if (row.cancelAtPeriodEnd) {
    await ensureNotCharging(row);
    return;
  }

  const isResting =
    now.getTime() - discount.updatedAt.getTime() >= PENDING_MIN_AGE_MS;
  const isPendingToSettle = discount.status === "pending" && isResting;
  if (!(isPendingToSettle || discount.status === "restoring")) {
    return;
  }

  const live = await readLiveDiscount(unfinished);
  if (!live) {
    return;
  }

  await (isPendingToSettle ? settlePending(live) : settleRestoring(live));
};
