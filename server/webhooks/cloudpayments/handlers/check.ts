import { and, desc, eq, inArray } from "drizzle-orm";
import {
  DEFAULT_CURRENCY_CODE,
  TOPUP_MAX_MAJOR_UNITS,
  TOPUP_MIN_MAJOR_UNITS,
  TOPUP_TESTER_MIN_MAJOR_UNITS,
} from "@/lib/billing/constants";
import { majorToMinorUnits } from "@/lib/billing/money";
import { db } from "@/server/db/connection";
import { subscription, user, userSubscription } from "@/server/db/schema";
import type { CloudPaymentsCheckWebhook } from "@/server/integrations/cloudpayments/cloudpayments-types";
import {
  getSubscriptionByCode,
  priceForCurrency,
} from "@/server/modules/billing/subscriptions";
import { isSubscriptionPurchaseAllowed } from "@/server/modules/billing/tester-plans";
import { findDiscountedCharge } from "@/server/modules/subscription/discount/find-discount";
import { hasNewerActiveSubscription } from "@/server/modules/subscription/queries/has-newer-active-subscription";
import { toLogSafePlan } from "@/server/webhooks/cloudpayments/log-safe-rows";

import {
  findTopupIntent,
  parseWebhookData,
  type TopupWebhookData,
} from "./utils";

const RECOVERABLE_STATUSES = ["active", "past_due"] as const;
const RUB_MINOR_UNITS = 2;

export async function handleCheckWebhook(
  payload: CloudPaymentsCheckWebhook
): Promise<Response> {
  const { AccountId, Amount, Data, Currency, SubscriptionId } = payload;

  console.info(
    `[CloudPayments:Check] Received webhook: AccountId=${AccountId}, Amount=${Amount}, Currency=${Currency}, SubscriptionId=${SubscriptionId}`
  );

  if (!AccountId) {
    console.error("[CloudPayments:Check] Missing AccountId");
    return Response.json({ code: 10 });
  }

  const users = await db
    .select({
      id: user.id,
      isTester: user.isTester,
      deletedAt: user.deletedAt,
    })
    .from(user)
    .where(eq(user.id, AccountId))
    .limit(1);

  if (users.length === 0) {
    console.error(`[CloudPayments:Check] User not found: ${AccountId}`);
    return Response.json({ code: 10 });
  }

  // Any charge: a subscription, a renewal of one, a top-up.
  if (users[0].deletedAt) {
    console.error(
      `[CloudPayments:Check] Declined a charge of the deleted account ${users[0].id}`
    );
    return Response.json({ code: 13 });
  }

  const data = parseWebhookData<TopupWebhookData>(Data);

  // One-time top-up: validate against the pending intent instead of the plan
  // catalog. Must run before plan resolution — the plan amount check below
  // would reject any top-up.
  const topupIntent = data?.sessionId
    ? await findTopupIntent(data.sessionId, AccountId)
    : null;

  if (data?.kind === "topup" || topupIntent !== null) {
    return checkTopup(payload, topupIntent, users[0].isTester);
  }

  if (SubscriptionId && (await isRetiredRecurrent(SubscriptionId))) {
    console.error(
      `[CloudPayments:Check] Declined a charge of the closed, cancelled or replaced subscription ${SubscriptionId}, user ${AccountId}`
    );
    return Response.json({ code: 13 });
  }

  let planName: string | null = null;
  if (data?.planName) {
    planName = data.planName;
  }

  if (!planName) {
    console.log(
      "[CloudPayments:Check] planName not found in Data, looking up subscription from database"
    );

    // 1. Look up by externalSubscriptionId (most specific, no status filter needed)
    if (SubscriptionId) {
      const subscriptions = await db
        .select({
          code: subscription.code,
          status: userSubscription.status,
        })
        .from(userSubscription)
        .innerJoin(
          subscription,
          eq(userSubscription.subscriptionId, subscription.id)
        )
        .where(eq(userSubscription.externalSubscriptionId, SubscriptionId))
        .limit(1);

      if (subscriptions.length > 0) {
        planName = subscriptions[0].code;
        console.log(
          `[CloudPayments:Check] Found plan ${planName} (status: ${subscriptions[0].status}) by SubscriptionId ${SubscriptionId}`
        );
      } else {
        console.log(
          `[CloudPayments:Check] No subscription found by SubscriptionId ${SubscriptionId}`
        );
      }
    }

    // 2. Fallback: look up by userId with active or past_due status
    if (!planName) {
      const subscriptionsByUser = await db
        .select({
          code: subscription.code,
          status: userSubscription.status,
        })
        .from(userSubscription)
        .innerJoin(
          subscription,
          eq(userSubscription.subscriptionId, subscription.id)
        )
        .where(
          and(
            eq(userSubscription.userId, AccountId),
            inArray(userSubscription.status, [...RECOVERABLE_STATUSES])
          )
        )
        // A replaced plan waits as `past_due` beside the current one.
        .orderBy(desc(eq(userSubscription.status, "active")))
        .limit(1);

      if (subscriptionsByUser.length > 0) {
        planName = subscriptionsByUser[0].code;
        console.log(
          `[CloudPayments:Check] Found plan ${planName} (status: ${subscriptionsByUser[0].status}) by AccountId ${AccountId}`
        );
      } else {
        console.log(
          `[CloudPayments:Check] No active/past_due subscription found for AccountId ${AccountId}`
        );
      }
    }
  }

  if (!planName) {
    console.error(
      `[CloudPayments:Check] Could not determine plan for user ${AccountId}`
    );
    return Response.json({ code: 13 });
  }

  const sub = await getSubscriptionByCode(planName);

  console.log(
    "[CloudPayments:Check] Plan:",
    planName,
    "Subscription:",
    toLogSafePlan(sub)
  );

  if (!sub || !sub.isActive) {
    console.error(`[CloudPayments:Check] Invalid plan: ${planName}`);
    return Response.json({ code: 13 });
  }

  if (
    !isSubscriptionPurchaseAllowed({
      code: sub.code,
      isTester: users[0].isTester,
    })
  ) {
    console.error(
      `[CloudPayments:Check] Plan ${planName} is tester-only; user ${AccountId} is not a tester`
    );
    return Response.json({ code: 13 });
  }

  // Pricing is keyed in RUB; CloudPayments Amount arrives in MAJOR RUB units.
  const expectedAmount = await priceForCurrency(sub.id, DEFAULT_CURRENCY_CODE);
  if (expectedAmount == null) {
    console.error(
      `[CloudPayments:Check] No ${DEFAULT_CURRENCY_CODE} price for plan ${planName}`
    );
    return Response.json({ code: 13 });
  }

  const receivedMinor = majorToMinorUnits(Number(Amount), RUB_MINOR_UNITS);
  console.log(
    `[CloudPayments:Check] Expected Amount (minor): ${expectedAmount}. Received (minor): ${receivedMinor}`
  );

  if (receivedMinor !== expectedAmount) {
    // Only the recurrent of a discounted subscription may charge its price.
    const discounted = await findDiscountedCharge({
      userId: users[0].id,
      externalSubscriptionId: SubscriptionId,
      amountMinor: receivedMinor,
    });
    if (discounted) {
      return Response.json({ code: 0 });
    }

    console.error(
      `[CloudPayments:Check] Check: amount mismatch. Expected ${expectedAmount}, got ${receivedMinor}`
    );
    return Response.json({ code: 12 });
  }

  return Response.json({ code: 0 });
}

/**
 * Whether the recurrent belongs to a subscription we closed, one the user has
 * cancelled, or a plan the user has replaced: its card must not be charged any more.
 */
async function isRetiredRecurrent(
  externalSubscriptionId: string
): Promise<boolean> {
  const [row] = await db
    .select({
      userId: userSubscription.userId,
      id: userSubscription.id,
      status: userSubscription.status,
      cancelAtPeriodEnd: userSubscription.cancelAtPeriodEnd,
      createdAt: userSubscription.createdAt,
    })
    .from(userSubscription)
    .where(eq(userSubscription.externalSubscriptionId, externalSubscriptionId))
    .orderBy(desc(eq(userSubscription.status, "active")))
    .limit(1);

  if (!row) {
    return false;
  }
  if (
    row.status === "cancelled" ||
    row.status === "expired" ||
    row.cancelAtPeriodEnd
  ) {
    return true;
  }

  return (
    row.status === "past_due" &&
    (await hasNewerActiveSubscription({
      userId: row.userId,
      boughtAt: row.createdAt,
      exceptRowId: row.id,
    }))
  );
}

type TopupIntentRow = Awaited<ReturnType<typeof findTopupIntent>>;

function checkTopup(
  payload: CloudPaymentsCheckWebhook,
  intent: TopupIntentRow,
  isTesterUser: boolean
): Response {
  const { Amount, Currency } = payload;

  if (!intent) {
    console.error(
      "[CloudPayments:Check][Topup] No pending top-up intent for session"
    );
    return Response.json({ code: 13 });
  }

  // `failed` is payable too: the widget offers another attempt after a
  // declined card, and `creditTopupForIntent` credits the intent once.
  if (intent.status !== "pending" && intent.status !== "failed") {
    console.error(
      `[CloudPayments:Check][Topup] Intent ${intent.sessionId} is not payable (status: ${intent.status})`
    );
    return Response.json({ code: 13 });
  }

  if (intent.expiresAt < new Date()) {
    console.error(
      `[CloudPayments:Check][Topup] Intent ${intent.sessionId} expired at ${intent.expiresAt.toISOString()}`
    );
    return Response.json({ code: 13 });
  }

  if ((Currency || "RUB").toUpperCase() !== "RUB") {
    console.error(
      `[CloudPayments:Check][Topup] Currency is not RUB: ${Currency}`
    );
    return Response.json({ code: 13 });
  }

  // Defense in depth: the create endpoint enforces these bounds, but never
  // trust a stored amount outside product limits. Testers are allowed below
  // the public minimum (matches the create endpoint).
  const minMajor = isTesterUser
    ? TOPUP_TESTER_MIN_MAJOR_UNITS
    : TOPUP_MIN_MAJOR_UNITS;
  const minMinor = majorToMinorUnits(minMajor, RUB_MINOR_UNITS);
  const maxMinor = majorToMinorUnits(TOPUP_MAX_MAJOR_UNITS, RUB_MINOR_UNITS);
  if (intent.amount < minMinor || intent.amount > maxMinor) {
    console.error(
      `[CloudPayments:Check][Topup] Intent amount ${intent.amount} outside allowed bounds`
    );
    return Response.json({ code: 13 });
  }

  const receivedMinor = majorToMinorUnits(Number(Amount), RUB_MINOR_UNITS);
  if (receivedMinor !== intent.amount) {
    console.error(
      `[CloudPayments:Check][Topup] Amount mismatch. Expected ${intent.amount}, got ${receivedMinor}`
    );
    return Response.json({ code: 12 });
  }

  console.info(
    `[CloudPayments:Check][Topup] Approved top-up of ${intent.amount} (minor) for session ${intent.sessionId}`
  );
  return Response.json({ code: 0 });
}
