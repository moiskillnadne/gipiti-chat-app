import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { minorToMajorUnits } from "@/lib/billing/money";
import { db } from "@/server/db/connection";
import { subscription, userSubscription } from "@/server/db/schema";
import {
  createSubscription,
  findSubscriptions,
  getSubscription,
} from "@/server/integrations/cloudpayments/cloudpayments";
import type {
  CloudPaymentsSubscription,
  CreateSubscriptionParams,
} from "@/server/integrations/cloudpayments/cloudpayments-types";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { getMinorUnits } from "@/server/modules/billing/currencies";
import {
  getActiveStatusSubscription,
  priceForCurrency,
} from "@/server/modules/billing/subscriptions";
import {
  type ResumePrice,
  readResumePrice,
} from "@/server/modules/subscription/discount/resume-discount";
import { resolveRecurrentInterval } from "@/server/modules/subscription/recurrent-interval";
import { getUserById } from "@/server/modules/users/queries/get-by-id";

export type ResumeOutcome =
  /** A fresh CloudPayments recurring subscription was created. */
  | "resumed"
  /** Nothing to do — the subscription was never pending cancellation. */
  | "already_active"
  /**
   * Cancellation flags cleared without touching CloudPayments — either the
   * CP subscription is still active, or the row has no card token (non-CP
   * test subscriptions renewed by cron).
   */
  | "flags_cleared"
  /** The paid period already ended — the user must re-subscribe. */
  | "expired"
  /** CloudPayments rejected or failed the subscription create call. */
  | "cp_failed";

export type ResumeResult = {
  outcome: ResumeOutcome;
};

async function clearCancellationFlags(rowId: string): Promise<void> {
  await db
    .update(userSubscription)
    .set({ cancelAtPeriodEnd: false, cancelledAt: null, updatedAt: new Date() })
    .where(eq(userSubscription.id, rowId));
}

/** Point the row at its recurrent and drop the cancellation flags. */
async function attachRecurrent(
  rowId: string,
  externalSubscriptionId: string
): Promise<void> {
  await db
    .update(userSubscription)
    .set({
      externalSubscriptionId,
      cancelAtPeriodEnd: false,
      cancelledAt: null,
      updatedAt: new Date(),
    })
    .where(eq(userSubscription.id, rowId));
}

/** How far the provider's first charge date may be from the one we asked for. */
const START_DATE_TOLERANCE_MS = 24 * 60 * 60 * 1000;
const TIME_ZONE_PATTERN = /(Z|[+-]\d{2}:?\d{2})$/;

/** The provider's dates are UTC and may come without a time zone suffix. */
const parseProviderDate = (value: string): number =>
  Date.parse(TIME_ZONE_PATTERN.test(value) ? value : `${value}Z`);

/**
 * The account's recurrents, or null when the provider did not tell: no answer,
 * a refusal, or something that is not a list. Null is not "there are none".
 */
async function listRecurrents(
  accountId: string
): Promise<CloudPaymentsSubscription[] | null> {
  try {
    const response = await findSubscriptions(accountId);
    return response.Success && Array.isArray(response.Model)
      ? response.Model
      : null;
  } catch (error) {
    console.error("Resume subscription: recurrents not listed", {
      userId: accountId,
      error,
    });
    return null;
  }
}

/**
 * A recurrent an earlier create made without us hearing the answer: active,
 * never charged, with one of the prices and about the same first charge date.
 */
const findCreatedRecurrent = (
  recurrents: readonly CloudPaymentsSubscription[],
  { startDate, currency }: CreateSubscriptionParams,
  { possibleAmounts }: ResumePrice
): CloudPaymentsSubscription | undefined =>
  recurrents.find(
    (recurrent) =>
      recurrent.Status === "Active" &&
      recurrent.SuccessfulTransactionsNumber === 0 &&
      possibleAmounts.includes(recurrent.Amount) &&
      recurrent.Currency === currency &&
      Math.abs(
        parseProviderDate(recurrent.StartDateIso) - parseProviderDate(startDate)
      ) <= START_DATE_TOLERANCE_MS
  );

/**
 * Whether the row's own recurrent still charges: `active`, `ended`, or
 * `unknown` when the provider did not tell.
 */
async function readRecurrentState(
  externalSubscriptionId: string
): Promise<"active" | "ended" | "unknown"> {
  try {
    const current = await getSubscription(externalSubscriptionId);
    if (!current.Success) {
      return "unknown";
    }
    return current.Model.Status === "Active" ? "active" : "ended";
  } catch (error) {
    console.error("Resume subscription: provider did not answer", {
      externalSubscriptionId,
      error,
    });
    return "unknown";
  }
}

/** The recurrent is there after all: keep it and drop the cancellation flags. */
async function adoptRecurrent(
  rowId: string,
  { Id: externalSubscriptionId, Amount }: CloudPaymentsSubscription,
  price: ResumePrice
): Promise<ResumeResult> {
  await attachRecurrent(rowId, externalSubscriptionId);
  await price.settle(externalSubscriptionId, Amount);
  console.log("Subscription resumed with an existing recurrent:", {
    rowId,
    externalSubscriptionId,
  });
  return { outcome: "resumed" };
}

/**
 * Create the recurrent. A call that fails without an answer may still have
 * created it, so it is looked for once more before the resume is failed.
 */
async function createRecurrent(
  row: { id: string; externalSubscriptionId: string | null },
  params: CreateSubscriptionParams,
  price: ResumePrice
): Promise<ResumeResult> {
  let response: Awaited<ReturnType<typeof createSubscription>>;
  try {
    response = await createSubscription({
      ...params,
      requestId: createRequestId(row, params),
    });
  } catch (error) {
    const recurrents = await listRecurrents(params.accountId);
    const created =
      recurrents && findCreatedRecurrent(recurrents, params, price);
    if (created) {
      return await adoptRecurrent(row.id, created, price);
    }
    // One fixed text, for an alert.
    console.error("resume: recurrent state unknown", {
      userId: params.accountId,
      rowId: row.id,
      startDate: params.startDate,
      error,
    });
    scheduleOpsAlert({
      key: "resume-recurrent-unknown",
      dedupeId: row.id,
      title: "Неизвестно, создалось ли автосписание при возобновлении",
      message:
        "Речь о деньгах: у CloudPayments может быть автосписание, о котором у нас нет записи. Найдите подписки этого пользователя в кабинете CloudPayments и отмените лишнюю.",
      details: {
        userId: params.accountId,
        rowId: row.id,
        startDate: params.startDate,
      },
    });
    return { outcome: "cp_failed" };
  }

  if (!(response.Success && response.Model?.Id)) {
    console.error(
      "CloudPayments subscription create failed on resume:",
      response.Message
    );
    return { outcome: "cp_failed" };
  }

  console.log("Subscription resumed via new CloudPayments subscription:", {
    userId: params.accountId,
    externalSubscriptionId: response.Model.Id,
    requestedStartDate: params.startDate,
    startDateIso: response.Model.StartDateIso,
  });

  await attachRecurrent(row.id, response.Model.Id);
  await price.settle(response.Model.Id, params.amount);

  return { outcome: "resumed" };
}

/** The same for every attempt to make the same recurrent, and only for those. */
const createRequestId = (
  row: { id: string; externalSubscriptionId: string | null },
  params: CreateSubscriptionParams
): string =>
  createHash("sha256")
    .update(JSON.stringify([row.id, row.externalSubscriptionId, params]))
    .digest("hex");

/**
 * Re-enables auto-renewal for a soft-cancelled subscription. CloudPayments
 * subscriptions cannot be reactivated after cancellation, so a new recurring
 * subscription is created from the stored card token with its first charge
 * at the current period boundary. The renewal then flows through the regular
 * `pay`/`recurrent` webhooks, which resolve the row by the new external id.
 *
 * A second try is safe after a create whose answer was lost: the recurrent it
 * made is looked up first, and the create carries an idempotency id.
 */
export async function resumeSubscription(
  userId: string
): Promise<ResumeResult> {
  const row = await getActiveStatusSubscription(userId);
  if (!row) {
    // The cleanup-cancelled cron already flipped the row to a terminal state.
    return { outcome: "expired" };
  }
  if (!row.cancelAtPeriodEnd) {
    return { outcome: "already_active" };
  }
  if (row.currentPeriodEnd.getTime() <= Date.now()) {
    // CP requires a future StartDate; the period boundary has passed.
    return { outcome: "expired" };
  }

  // If CloudPayments never actually cancelled (e.g. the cancel flag came from
  // a webhook race), clearing our flags is enough — keep the existing CP id.
  const { externalSubscriptionId } = row;
  if (externalSubscriptionId) {
    const state = await readRecurrentState(externalSubscriptionId);
    const isListedActive =
      state === "unknown" &&
      (await listRecurrents(userId))?.some(
        (recurrent) =>
          recurrent.Id === externalSubscriptionId &&
          recurrent.Status === "Active"
      );
    if (state === "active" || isListedActive) {
      await clearCancellationFlags(row.id);
      return { outcome: "flags_cleared" };
    }
    // It may still charge the card: a second one would charge it twice.
    if (state === "unknown") {
      return { outcome: "cp_failed" };
    }
  }

  if (!row.cardToken) {
    await clearCancellationFlags(row.id);
    return { outcome: "flags_cleared" };
  }

  const [userRecord, catalogRows, priceMinor, minorUnits] = await Promise.all([
    getUserById(userId),
    db
      .select()
      .from(subscription)
      .where(eq(subscription.id, row.subscriptionId))
      .limit(1),
    priceForCurrency(row.subscriptionId, row.currencyCode),
    getMinorUnits(row.currencyCode),
  ]);

  const catalog = catalogRows[0];
  if (!(userRecord?.email && catalog) || priceMinor == null) {
    console.error("Resume subscription: missing user/catalog/price data", {
      userId,
      subscriptionId: row.subscriptionId,
    });
    return { outcome: "cp_failed" };
  }

  const { interval, period } = resolveRecurrentInterval(
    catalog.billingPeriod,
    catalog.billingPeriodCount
  );

  // CloudPayments expects a UTC datetime without timezone suffix.
  const startDate = row.currentPeriodEnd.toISOString().slice(0, 19);

  // The catalog price, or the discounted one while such charges are left.
  const price = await readResumePrice({
    row,
    fullPriceMinor: priceMinor,
    minorUnits,
  });

  const params: CreateSubscriptionParams = {
    token: row.cardToken,
    accountId: userId,
    description: `Подписка ${catalog.displayName ?? catalog.code}`,
    email: userRecord.email,
    amount: minorToMajorUnits(price.amountMinor, minorUnits),
    currency: row.currencyCode,
    requireConfirmation: false,
    startDate,
    interval,
    period,
  };

  try {
    const recurrents = await listRecurrents(userId);
    if (!recurrents) {
      return { outcome: "cp_failed" };
    }
    const created = findCreatedRecurrent(recurrents, params, price);

    return created
      ? await adoptRecurrent(row.id, created, price)
      : await createRecurrent(row, params, price);
  } catch (error) {
    console.error("Failed to resume subscription:", error);
    return { outcome: "cp_failed" };
  }
}
