import type { Page } from "@playwright/test";
import { genSaltSync, hashSync } from "bcrypt-ts";
import { and, eq, inArray, like, lt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
// Import schema types directly (schema doesn't have server-only)
import {
  balance,
  currency,
  subscription,
  subscriptionPrice,
  user,
  userSubscription,
} from "@/server/db/schema";
import { TIMEOUTS } from "../../fixtures";
import { LoginPage } from "../../pages/auth";

const CHAT_URL_REGEX = /\/chat/;
const STALE_AFTER_MS = 60 * 60 * 1000;
export const SECOND_CURRENCY_CODE = "XTS";
export const NBSP_REGEX = /\u00A0/g;

export const SEED_PASSWORD = "TestPassword123!";
export const PLAN_CODE_PREFIX = "e2e_billing_";
export const PLAN_PRICE_MINOR = 99_000;
export const NEXT_BILLING_DATE = new Date("2030-03-15T09:30:00.000Z");

export type SeededAccount = { userId: string; email: string };

const openDatabase = () => {
  const connectionString = process.env.POSTGRES_URL;
  if (!connectionString) {
    throw new Error("POSTGRES_URL is required to seed billing data");
  }
  const client = postgres(connectionString);
  return { client, db: drizzle(client) };
};

type Database = ReturnType<typeof openDatabase>["db"];

export const withDatabase = async <TResult>(
  work: (db: Database) => Promise<TResult>
): Promise<TResult> => {
  const { client, db } = openDatabase();
  try {
    return await work(db);
  } finally {
    await client.end();
  }
};

/**
 * What a killed run left behind: plans and accounts of this spec that are over
 * an hour old. Younger ones belong to tests running on other workers.
 */
export async function sweepStaleLeftovers(): Promise<void> {
  await withDatabase(async (db) => {
    const staleBefore = new Date(Date.now() - STALE_AFTER_MS);
    await db
      .delete(user)
      .where(
        and(like(user.email, "e2e-billing-%"), lt(user.createdAt, staleBefore))
      );
    const stalePlans = await db
      .select({ id: subscription.id })
      .from(subscription)
      .where(
        and(
          like(subscription.code, `${PLAN_CODE_PREFIX}%`),
          lt(subscription.createdAt, staleBefore)
        )
      );
    const stalePlanIds = stalePlans.map(({ id }) => id);
    if (stalePlanIds.length === 0) {
      return;
    }
    await db
      .delete(userSubscription)
      .where(inArray(userSubscription.subscriptionId, stalePlanIds));
    await db.delete(subscription).where(inArray(subscription.id, stalePlanIds));
  });
}

/** A verified account of its own, with a RUB balance of the given pools. */
export async function seedAccount({
  email,
  subscriptionPoolMinor,
  topupPoolMinor,
  isTester = false,
  currencyCode = "RUB",
  isEmailVerified = true,
  signupBonusWithheldReason = null,
}: {
  email: string;
  subscriptionPoolMinor: number;
  topupPoolMinor: number;
  isTester?: boolean;
  currencyCode?: string;
  isEmailVerified?: boolean;
  signupBonusWithheldReason?: "device" | null;
}): Promise<SeededAccount> {
  return await withDatabase(async (db) => {
    // The dictionary row may not exist in a fresh database.
    await db
      .insert(currency)
      .values({ code: "RUB", name: "Russian ruble", symbol: "₽" })
      .onConflictDoNothing();
    // A second dictionary row, added once and left (nothing else uses the code).
    await db
      .insert(currency)
      .values({
        code: SECOND_CURRENCY_CODE,
        name: "Test currency",
        symbol: "¤",
      })
      .onConflictDoNothing();
    const [account] = await db
      .insert(user)
      .values({
        email,
        password: hashSync(SEED_PASSWORD, genSaltSync(10)),
        emailVerified: isEmailVerified,
        signupBonusWithheldReason,
        isTester,
      })
      .returning({ id: user.id });
    await db.insert(balance).values({
      userId: account.id,
      currencyCode,
      subscriptionAmount: subscriptionPoolMinor,
      topupAmount: topupPoolMinor,
    });

    return { userId: account.id, email };
  });
}

type SubscriptionSeed = {
  status?: "active" | "past_due";
  cancelAtPeriodEnd?: boolean;
  currencyCode?: string;
};

/**
 * A monthly plan of the catalogue and the user's subscription to it. The plan
 * is inactive in the catalogue, so a run that is killed leaves nothing on the
 * pricing pages (`getLatestSubscription` and `priceForCurrency` do not look at
 * `Subscription.isActive`; the price row stays active, which they do check).
 */
export async function seedSubscription(
  userId: string,
  planCode: string,
  {
    status = "active",
    cancelAtPeriodEnd = false,
    currencyCode = "RUB",
  }: SubscriptionSeed = {}
): Promise<void> {
  await withDatabase(async (db) => {
    const [plan] = await db
      .insert(subscription)
      .values({
        code: planCode,
        displayName: "E2E План",
        billingPeriod: "monthly",
        isActive: false,
      })
      .returning({ id: subscription.id });
    await db.insert(subscriptionPrice).values({
      subscriptionId: plan.id,
      currencyCode,
      price: PLAN_PRICE_MINOR,
    });
    await db.insert(userSubscription).values({
      userId,
      subscriptionId: plan.id,
      currencyCode,
      status,
      cancelAtPeriodEnd,
      cancelledAt: cancelAtPeriodEnd ? new Date() : null,
      currentPeriodStart: new Date("2030-02-15T09:30:00.000Z"),
      currentPeriodEnd: NEXT_BILLING_DATE,
      nextBillingDate: NEXT_BILLING_DATE,
      cardMask: "Visa ****4242",
    });
  });
}

/** The account goes with its balance, chats and transactions (cascade); the plan is removed after. */
export async function removeAccount(
  email: string,
  planCode: string
): Promise<void> {
  await withDatabase(async (db) => {
    await db.delete(user).where(eq(user.email, email));
    await db.delete(subscription).where(eq(subscription.code, planCode));
  });
}

export const signIn = async (page: Page, email: string): Promise<void> => {
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.login(email, SEED_PASSWORD);
  await page.waitForURL(CHAT_URL_REGEX, { timeout: TIMEOUTS.formSubmission });
};

/** The visible text of a locator with the non-breaking spaces of ru-RU turned to plain ones. */
export const textOf = async (page: Page, selector: string): Promise<string> =>
  ((await page.locator(selector).first().innerText()) ?? "").replace(
    NBSP_REGEX,
    " "
  );
