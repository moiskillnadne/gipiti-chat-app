/**
 * Seeding, webhook calls and failure injection for the subscription money
 * tests (`pay`, `recurrent`, `fail`, `check` and the period-end crons).
 */
import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { vi } from "vitest";

import { POST } from "@/app/api/webhooks/cloudpayments/route";
import { db } from "@/server/db/connection";
import {
  subscription,
  subscriptionPrice,
  type UserSubscription,
  userSubscription,
} from "@/server/db/schema";

import { signedWebhookRequest, type WebhookType } from "./helpers";

export const PLAN_PRICE_MINOR = 99_900;
export const DAY_MS = 24 * 60 * 60 * 1000;

export type SeededPlan = { id: string; code: string };

/** A monthly plan with a RUB price; a given `code` may already exist. */
export const seedPricedPlan = async (
  code = `scenario_${randomUUID()}`
): Promise<SeededPlan> => {
  await db
    .insert(subscription)
    .values({ code, billingPeriod: "monthly" })
    .onConflictDoNothing();
  const [plan] = await db
    .select({ id: subscription.id })
    .from(subscription)
    .where(eq(subscription.code, code));
  await db.insert(subscriptionPrice).values({
    subscriptionId: plan.id,
    currencyCode: "RUB",
    price: PLAN_PRICE_MINOR,
  });

  return { id: plan.id, code };
};

export const seedSubscriptionRow = async ({
  userId,
  planId,
  status = "active",
  externalId = `sc_${randomUUID()}`,
  periodEndInDays = 20,
  boughtDaysAgo = 10,
  cancelAtPeriodEnd = false,
}: {
  userId: string;
  planId: string;
  status?: UserSubscription["status"];
  externalId?: string | null;
  periodEndInDays?: number;
  boughtDaysAgo?: number;
  cancelAtPeriodEnd?: boolean;
}): Promise<UserSubscription> => {
  const boughtAt = new Date(Date.now() - boughtDaysAgo * DAY_MS);
  const periodEnd = new Date(Date.now() + periodEndInDays * DAY_MS);
  const [row] = await db
    .insert(userSubscription)
    .values({
      userId,
      subscriptionId: planId,
      currencyCode: "RUB",
      status,
      currentPeriodStart: boughtAt,
      currentPeriodEnd: periodEnd,
      nextBillingDate: periodEnd,
      externalSubscriptionId: externalId,
      lastPaymentDate: boughtAt,
      createdAt: boughtAt,
      cancelAtPeriodEnd,
    })
    .returning();

  return row;
};

export const readSubscriptionRow = async (
  id: string
): Promise<UserSubscription> => {
  const [row] = await db
    .select()
    .from(userSubscription)
    .where(eq(userSubscription.id, id));

  return row;
};

/** `yyyy-MM-dd HH:mm:ss` in UTC, as CloudPayments sends dates. */
export const providerDate = (date: Date = new Date()): string =>
  date.toISOString().slice(0, 19).replace("T", " ");

/** Send a signed notification and return its `code`. */
export const deliver = async (
  type: WebhookType,
  payload: Record<string, unknown>
): Promise<number> => {
  const response = await POST(signedWebhookRequest(type, payload));
  const body: { code: number } = await response.json();

  return body.code;
};

export const payPayload = ({
  userId,
  plan,
  externalId,
  transactionId,
  chargedAt = new Date(),
  sessionId = `ps_${randomUUID().replaceAll("-", "")}`,
}: {
  userId: string;
  plan: SeededPlan;
  externalId: string;
  transactionId: number;
  chargedAt?: Date;
  sessionId?: string;
}): Record<string, unknown> => ({
  AccountId: userId,
  Amount: PLAN_PRICE_MINOR / 100,
  Currency: "RUB",
  TransactionId: transactionId,
  SubscriptionId: externalId,
  DateTime: providerDate(chargedAt),
  Data: JSON.stringify({ planName: plan.code, sessionId }),
});

export const recurrentPayload = ({
  userId,
  externalId,
  status = "Active",
  chargedAt,
  successfulCount = 1,
}: {
  userId: string;
  externalId: string;
  status?: string;
  chargedAt?: Date;
  /** 0 in the notification of a recurrent that was only created. */
  successfulCount?: number;
}): Record<string, unknown> => ({
  Id: externalId,
  AccountId: userId,
  Amount: PLAN_PRICE_MINOR / 100,
  Status: status,
  SuccessfulTransactionsNumber: successfulCount,
  ...(chargedAt ? { LastTransactionDate: providerDate(chargedAt) } : {}),
});

const FAILURE_TRIGGER = "scenario_injected_failure";

/**
 * Make every write to `table` for this user fail, inside whatever transaction
 * makes it: a database failure between the steps of a handler.
 */
export const failWrites = async (
  table: "Transaction" | "PaymentIntent",
  userId: string
): Promise<void> => {
  await db.execute(
    sql.raw(`
      CREATE OR REPLACE FUNCTION ${FAILURE_TRIGGER}() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'injected failure'; END $$ LANGUAGE plpgsql
    `)
  );
  await db.execute(
    sql.raw(`
      CREATE TRIGGER ${FAILURE_TRIGGER} BEFORE INSERT OR UPDATE ON "${table}"
      FOR EACH ROW WHEN (NEW.user_id = '${userId}')
      EXECUTE FUNCTION ${FAILURE_TRIGGER}()
    `)
  );
};

export const allowWrites = async (): Promise<void> => {
  await db.execute(
    sql.raw(`DROP FUNCTION IF EXISTS ${FAILURE_TRIGGER}() CASCADE`)
  );
};

/**
 * CloudPayments over `fetch`: each recurrent is cancelled unless `failing`
 * names it, then the call fails. Returns the ids it was asked to cancel.
 */
export const stubProvider = (failing: Set<string> = new Set()): string[] => {
  const cancelled: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const { Id } = JSON.parse(String(init?.body)) as { Id: string };
    if (failing.has(Id)) {
      return Promise.reject(new Error("provider timeout"));
    }
    if (String(input).endsWith("/subscriptions/cancel")) {
      cancelled.push(Id);
      return Promise.resolve(
        Response.json({ Success: true, Model: null, Message: null })
      );
    }

    return Promise.resolve(
      Response.json({
        Success: true,
        Model: { Status: "Cancelled" },
        Message: null,
      })
    );
  });

  return cancelled;
};
