import type { BrowserContext, Page, Route } from "@playwright/test";
import { and, eq } from "drizzle-orm";
import { encryptOverrides } from "flags";
import {
  balance,
  subscription,
  subscriptionPrice,
  transaction,
  userSubscription,
} from "@/server/db/schema";
import { type SeededAccount, seedAccount, withDatabase } from "./billing-seed";

const FLAG_COOKIE_NAME = "vercel-flag-overrides";
const WIDGET_SCRIPT_URL =
  "https://widget.cloudpayments.ru/bundles/cloudpayments.js";

/** The catalogue plan a regular user is offered; created when missing. */
const CATALOG_PLAN_CODE = "basic_monthly";
const CATALOG_PLAN_PRICE_MINOR = 99_900;

/** What the account was credited with before it spent anything. */
const CREDITED_MINOR = 10_000;

/** Stands in for the CloudPayments script: nothing is charged or reached. */
const FAKE_WIDGET_SCRIPT = `
window.__widgetCallbacks = null;
window.cp = {
  CloudPayments: function () {
    this.pay = function (scheme, options, callbacks) {
      window.__widgetOptions = options;
      window.__widgetCallbacks = callbacks;
    };
  },
};
`;

type FakeWidgetWindow = Window & {
  __widgetOptions?: unknown;
  __widgetCallbacks?: {
    onSuccess?: (options: unknown) => void;
    onFail?: (reason: string, options: unknown) => void;
    onComplete?: (result: { success: boolean }, options: unknown) => void;
  } | null;
};

export const setPaywallFlag = async (
  page: Page,
  isEnabled: boolean,
  baseUrl: string
): Promise<void> => {
  const value = await encryptOverrides(
    { isPaywallEnabled: isEnabled },
    process.env.FLAGS_SECRET
  );
  // The root path: the API must get the same flags as the page.
  await page
    .context()
    .addCookies([
      { name: FLAG_COOKIE_NAME, value, url: new URL("/", baseUrl).href },
    ]);
};

/** A verified account that was credited once and has `leftMinor` of it. */
export const seedSpender = async (
  email: string,
  leftMinor: number
): Promise<SeededAccount> => {
  const account = await seedAccount({
    email,
    subscriptionPoolMinor: 0,
    topupPoolMinor: leftMinor,
  });
  await withDatabase(async (db) => {
    await db.insert(transaction).values({
      userId: account.userId,
      type: "welcome",
      currencyCode: "RUB",
      pool: "topup",
      amount: CREDITED_MINOR,
      subscriptionBalanceAfter: 0,
      topupBalanceAfter: CREDITED_MINOR,
    });
  });

  return account;
};

export const setBalanceLeft = (
  userId: string,
  leftMinor: number
): Promise<void> =>
  withDatabase(async (db) => {
    await db
      .update(balance)
      .set({ topupAmount: leftMinor })
      .where(eq(balance.userId, userId));
  });

/** What the webhook writes for a paid top-up: the account has now paid by card. */
export const creditCardTopup = (
  userId: string,
  amountMinor: number
): Promise<void> =>
  withDatabase(async (db) => {
    await db
      .update(balance)
      .set({ topupAmount: amountMinor })
      .where(eq(balance.userId, userId));
    await db.insert(transaction).values({
      userId,
      type: "topup_purchase",
      currencyCode: "RUB",
      pool: "topup",
      amount: amountMinor,
      subscriptionBalanceAfter: 0,
      topupBalanceAfter: amountMinor,
      referenceType: "payment_intent",
      referenceId: "e2e-intent",
    });
  });

export const ensureCatalogPlan = (): Promise<string> =>
  withDatabase(async (db) => {
    await db
      .insert(subscription)
      .values({
        code: CATALOG_PLAN_CODE,
        displayName: "Standard",
        billingPeriod: "monthly",
        isActive: true,
      })
      .onConflictDoNothing();
    const [plan] = await db
      .select({ id: subscription.id })
      .from(subscription)
      .where(eq(subscription.code, CATALOG_PLAN_CODE));
    const [existingPrice] = await db
      .select({ id: subscriptionPrice.id })
      .from(subscriptionPrice)
      .where(
        and(
          eq(subscriptionPrice.subscriptionId, plan.id),
          eq(subscriptionPrice.currencyCode, "RUB")
        )
      );
    if (!existingPrice) {
      await db.insert(subscriptionPrice).values({
        subscriptionId: plan.id,
        currencyCode: "RUB",
        price: CATALOG_PLAN_PRICE_MINOR,
      });
    }

    return plan.id;
  });

export const seedActiveSubscription = (
  userId: string,
  planId: string
): Promise<void> =>
  withDatabase(async (db) => {
    const periodEnd = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
    await db.insert(userSubscription).values({
      userId,
      subscriptionId: planId,
      currencyCode: "RUB",
      status: "active",
      cancelAtPeriodEnd: false,
      currentPeriodStart: new Date(),
      currentPeriodEnd: periodEnd,
      nextBillingDate: periodEnd,
      cardMask: "Visa ****4242",
    });
  });

export const installFakeWidget = (page: Page): Promise<unknown> =>
  page.route(WIDGET_SCRIPT_URL, (route: Route) =>
    route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: FAKE_WIDGET_SCRIPT,
    })
  );

export const waitForWidget = (page: Page): Promise<unknown> =>
  page.waitForFunction(() =>
    Boolean((window as unknown as FakeWidgetWindow).__widgetCallbacks)
  );

/** What the widget does after `pay`: reports a payment or a decline, or is closed. */
export const settleWidget = (
  page: Page,
  outcome: "success" | "cancel" | "decline"
): Promise<void> =>
  page.evaluate((nextOutcome) => {
    const { __widgetCallbacks: callbacks, __widgetOptions: options } =
      window as unknown as FakeWidgetWindow;
    if (nextOutcome === "success") {
      callbacks?.onSuccess?.(options);
      return;
    }
    const reason =
      nextOutcome === "cancel" ? "User has cancelled" : "Declined by the bank";
    callbacks?.onFail?.(reason, options);
    callbacks?.onComplete?.({ success: false }, options);
  }, outcome);

/** Answers every status read of any intent with `status`. */
export const answerIntentStatus = (
  page: Page | BrowserContext,
  kind: "subscription" | "topup",
  status: "succeeded" | "expired" | "pending" | "failed",
  amountMinor: number
): Promise<unknown> =>
  page.route("**/api/v1/payment-intents/*", (route: Route) => {
    if (route.request().method() !== "GET") {
      return route.fallback();
    }
    const money = (value: number) => ({
      amountMinor: value,
      currencyCode: "RUB",
    });

    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: route.request().url().split("/").at(-1),
        kind,
        status,
        amount: money(amountMinor),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        failureCode: null,
        subscription: null,
        balance:
          status === "succeeded"
            ? {
                subscription: money(0),
                topup: money(amountMinor),
                total: money(amountMinor),
              }
            : null,
      }),
    });
  });

/** The reported payment the window holds, as the browser keeps it. */
export const waitForHeldPayment = (page: Page): Promise<unknown> =>
  page.waitForFunction(() =>
    Object.entries(localStorage).some(
      ([key, value]) =>
        key.startsWith("gipiti:paywall-payment:") && value.includes("intentId")
    )
  );
