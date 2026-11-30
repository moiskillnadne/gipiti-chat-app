import { randomUUID } from "node:crypto";

import { and, count, eq, isNotNull } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { POST as postWebhook } from "@/app/api/webhooks/cloudpayments/route";
import { toPaymentIntentDto } from "@/server/api/v1/_mappers/payment-intent";
import { db } from "@/server/db/connection";
import {
  paymentIntent,
  subscription,
  subscriptionPrice,
  userSubscription,
} from "@/server/db/schema";
import { seedUserInCurrency } from "@/server/modules/billing/__integration__/seed-billing-data";
import {
  type CreatePaymentIntentResult,
  createPaymentIntent,
} from "@/server/modules/payments/create-payment-intent";
import { getPaymentIntentStatus } from "@/server/modules/payments/get-payment-intent-status";
import {
  closeDatabaseConnection,
  readBalance,
  readPaymentIntent,
  readUserSubscriptions,
  resetMoneyTables,
  seedActiveUserSubscription,
  seedCurrency,
  seedPaymentIntent,
  seedSubscriptionPlan,
  seedUserWithBalance,
  settleWithinDeadline,
  signedWebhookRequest,
} from "@/tests/integration/helpers";

const TOPUP_MINOR = 75_000;
const TOPUP_MAJOR = 750;
const PLAN_PRICE_MINOR = 99_900;
const PLAN_PRICE_MAJOR = 999;
const HOUR_MS = 60 * 60 * 1000;
const DEADLINE_MS = 30_000;
const KEYED_LIMIT = 20;

const newKey = (): string => `k${randomUUID().replaceAll("-", "")}`;

describe("POST /payment-intents against a real database", () => {
  let planCode: string;
  let planId: string;

  beforeAll(async () => {
    await seedCurrency();
    planCode = `intent_it_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    const [plan] = await db
      .insert(subscription)
      .values({ code: planCode, displayName: "Standard IT" })
      .returning({ id: subscription.id });
    planId = plan.id;
    await db.insert(subscriptionPrice).values({
      subscriptionId: planId,
      currencyCode: "RUB",
      price: PLAN_PRICE_MINOR,
    });
  });

  beforeEach(async () => {
    await resetMoneyTables();
    await seedCurrency();
  });

  afterAll(async () => {
    await resetMoneyTables();
    await db
      .delete(subscriptionPrice)
      .where(eq(subscriptionPrice.subscriptionId, planId));
    await db.delete(subscription).where(eq(subscription.id, planId));
    await closeDatabaseConnection();
  });

  /** A user with a balance and an active subscription, who may top up. */
  const seedSubscriber = async (): Promise<string> => {
    const userId = await seedUserWithBalance();
    await seedActiveUserSubscription({
      userId,
      subscriptionId: await seedSubscriptionPlan(),
      externalSubscriptionId: `sub_${randomUUID()}`,
    });

    return userId;
  };

  const requestTopup = (
    userId: string,
    idempotencyKey: string,
    amountMinor = TOPUP_MINOR
  ): Promise<CreatePaymentIntentResult> =>
    createPaymentIntent({
      userId,
      idempotencyKey,
      request: { kind: "topup", amountMinor },
      isTopupEnabled: true,
    });

  const requestSubscription = (
    userId: string,
    idempotencyKey: string
  ): Promise<CreatePaymentIntentResult> =>
    createPaymentIntent({
      userId,
      idempotencyKey,
      request: { kind: "subscription", planCode },
      isTopupEnabled: false,
    });

  const intentRowsOf = async (userId: string) =>
    await db
      .select()
      .from(paymentIntent)
      .where(eq(paymentIntent.userId, userId));

  const readyView = (result: CreatePaymentIntentResult) => {
    if (result.status !== "ready") {
      throw new Error(`expected a ready intent, got ${result.status}`);
    }

    return result.view;
  };

  const widgetOf = (result: CreatePaymentIntentResult) =>
    toPaymentIntentDto({
      view: readyView(result),
      publicId: "pk_integration_test",
      topupDescription: "Пополнить баланс",
    }).cloudpayments;

  const deliver = async (
    type: "check" | "pay" | "fail",
    payload: Record<string, unknown>
  ): Promise<unknown> =>
    await (await postWebhook(signedWebhookRequest(type, payload))).json();

  describe("idempotency", () => {
    it("makes one row and ten identical answers for ten concurrent requests with one key", async () => {
      // Arrange
      const userId = await seedSubscriber();
      const key = newKey();

      // Act
      const results = await settleWithinDeadline(
        Promise.all(
          Array.from({ length: 10 }, () => requestTopup(userId, key))
        ),
        DEADLINE_MS
      );

      // Assert
      const rows = await intentRowsOf(userId);
      expect(rows).toHaveLength(1);
      expect(results.every((result) => result.status === "ready")).toBe(true);
      const widgets = results.map((result) => JSON.stringify(widgetOf(result)));
      expect(new Set(widgets).size).toBe(1);
      const ids = results.map((result) => readyView(result).intent.id);
      expect(new Set(ids)).toEqual(new Set([rows[0].id]));
      expect(rows[0].idempotencyKey).toBe(key);
    });

    it("answers a replay with the same intent and a rebuilt widget payload", async () => {
      // Arrange
      const userId = await seedSubscriber();
      const key = newKey();
      const first = await requestTopup(userId, key);

      // Act
      const second = await requestTopup(userId, key);

      // Assert
      expect(second).toMatchObject({ status: "ready", isReplay: true });
      expect(widgetOf(second)).toEqual(widgetOf(first));
    });

    it("refuses the same key with another amount, and with another kind", async () => {
      // Arrange
      const userId = await seedSubscriber();
      const key = newKey();
      await requestTopup(userId, key);

      // Act
      const otherAmount = await requestTopup(userId, key, 100_000);
      const otherKind = await requestSubscription(userId, key);

      // Assert
      expect(otherAmount).toEqual({ status: "idempotency_key_mismatch" });
      expect(otherKind).toEqual({ status: "idempotency_key_mismatch" });
      expect(await intentRowsOf(userId)).toHaveLength(1);
    });

    it("does not share keys between users", async () => {
      // Arrange
      const firstUser = await seedSubscriber();
      const secondUser = await seedSubscriber();
      const key = newKey();

      // Act
      const first = await requestTopup(firstUser, key);
      const second = await requestTopup(secondUser, key);

      // Assert
      expect(first).toMatchObject({ status: "ready", isReplay: false });
      expect(second).toMatchObject({ status: "ready", isReplay: false });
    });

    it("calls the key spent once its intent is paid, and never hands back the payload", async () => {
      // Arrange
      const userId = await seedSubscriber();
      const key = newKey();
      const widget = widgetOf(await requestTopup(userId, key));
      const data = JSON.stringify(widget.data);
      await deliver("check", {
        AccountId: userId,
        Amount: TOPUP_MAJOR,
        Currency: "RUB",
        Data: data,
      });
      await deliver("pay", {
        AccountId: userId,
        TransactionId: 5001,
        Amount: TOPUP_MAJOR,
        Currency: "RUB",
        Data: data,
      });

      // Act
      const replay = await requestTopup(userId, key);

      // Assert
      expect(replay).toEqual({ status: "idempotency_key_spent" });
    });

    it("calls the key spent once its intent has expired", async () => {
      // Arrange
      const userId = await seedSubscriber();
      const key = newKey();
      const created = await requestTopup(userId, key);
      await db
        .update(paymentIntent)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(paymentIntent.id, readyView(created).intent.id));

      // Act
      const replay = await requestTopup(userId, key);

      // Assert
      expect(replay).toEqual({ status: "idempotency_key_spent" });
    });

    it("calls the key spent when the replay comes after the 120-second window", async () => {
      // Arrange
      const userId = await seedSubscriber();
      const key = newKey();
      const created = await requestTopup(userId, key);
      await db
        .update(paymentIntent)
        .set({ createdAt: new Date(Date.now() - 121 * 1000) })
        .where(eq(paymentIntent.id, readyView(created).intent.id));

      // Act
      const replay = await requestTopup(userId, key);

      // Assert
      expect(replay).toEqual({ status: "idempotency_key_spent" });
    });

    it("answers a subscription replay with already_subscribed once the account is subscribed", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const key = newKey();
      await requestSubscription(userId, key);
      await seedActiveUserSubscription({
        userId,
        subscriptionId: await seedSubscriptionPlan(),
        externalSubscriptionId: `sub_${randomUUID()}`,
      });

      // Act
      const replay = await requestSubscription(userId, key);

      // Assert
      expect(replay).toEqual({ status: "already_subscribed" });
    });

    it("calls the key spent once its intent has failed", async () => {
      // Arrange
      const userId = await seedSubscriber();
      const key = newKey();
      const created = await requestTopup(userId, key);
      await db
        .update(paymentIntent)
        .set({ status: "failed" })
        .where(eq(paymentIntent.id, readyView(created).intent.id));

      // Act
      const replay = await requestTopup(userId, key);

      // Assert
      expect(replay).toEqual({ status: "idempotency_key_spent" });
    });
  });

  describe("the limit of 20 keyed intents an hour", () => {
    const seedKeyedIntents = async (
      userId: string,
      howMany: number
    ): Promise<string[]> => {
      const keys = Array.from({ length: howMany }, newKey);
      for (const key of keys) {
        await seedPaymentIntent({
          userId,
          kind: "topup",
          amount: TOPUP_MINOR,
          idempotencyKey: key,
        });
      }

      return keys;
    };

    it("refuses the 21st intent, says when to retry, and still answers a replay", async () => {
      // Arrange
      const userId = await seedSubscriber();
      const keys = await seedKeyedIntents(userId, KEYED_LIMIT);

      // Act
      const twentyFirst = await requestTopup(userId, newKey());
      const replay = await requestTopup(userId, keys[0]);

      // Assert
      expect(twentyFirst.status).toBe("rate_limited");
      if (twentyFirst.status === "rate_limited") {
        expect(twentyFirst.retryAfterSeconds).toBeGreaterThan(0);
        expect(twentyFirst.retryAfterSeconds).toBeLessThanOrEqual(
          HOUR_MS / 1000
        );
      }
      expect(replay).toMatchObject({ status: "ready", isReplay: true });
    });

    it("does not count intents without a key, or intents older than an hour", async () => {
      // Arrange
      const userId = await seedSubscriber();
      for (let index = 0; index < KEYED_LIMIT; index++) {
        await seedPaymentIntent({
          userId,
          kind: "topup",
          amount: TOPUP_MINOR,
        });
      }
      await seedPaymentIntent({
        userId,
        kind: "topup",
        amount: TOPUP_MINOR,
        idempotencyKey: newKey(),
        createdAt: new Date(Date.now() - HOUR_MS - 60_000),
      });

      // Act
      const result = await requestTopup(userId, newKey());

      // Assert
      expect(result.status).toBe("ready");
    });

    it("never lets twenty concurrent requests with different keys exceed the limit", async () => {
      // Arrange
      const userId = await seedSubscriber();
      const alreadyMade = 10;
      await seedKeyedIntents(userId, alreadyMade);

      // Act
      const results = await settleWithinDeadline(
        Promise.all(
          Array.from({ length: 20 }, () => requestTopup(userId, newKey()))
        ),
        DEADLINE_MS
      );

      // Assert
      const ready = results.filter((result) => result.status === "ready");
      const limited = results.filter(
        (result) => result.status === "rate_limited"
      );
      expect(ready).toHaveLength(KEYED_LIMIT - alreadyMade);
      expect(limited).toHaveLength(20 - (KEYED_LIMIT - alreadyMade));
      const [{ total }] = await db
        .select({ total: count() })
        .from(paymentIntent)
        .where(
          and(
            eq(paymentIntent.userId, userId),
            isNotNull(paymentIntent.idempotencyKey)
          )
        );
      expect(total).toBe(KEYED_LIMIT);
    });
  });

  describe("buying a subscription", () => {
    it("refuses an account whose subscription is active", async () => {
      // Arrange
      const userId = await seedSubscriber();

      // Act
      const result = await requestSubscription(userId, newKey());

      // Assert
      expect(result).toEqual({ status: "already_subscribed" });
    });

    it("refuses an account whose subscription is cancelled but has time left", async () => {
      // Arrange
      const userId = await seedSubscriber();
      await db
        .update(userSubscription)
        .set({ cancelAtPeriodEnd: true, cancelledAt: new Date() })
        .where(eq(userSubscription.userId, userId));

      // Act
      const result = await requestSubscription(userId, newKey());

      // Assert
      expect(result).toEqual({ status: "already_subscribed" });
    });

    it("lets a past_due account buy", async () => {
      // Arrange
      const userId = await seedSubscriber();
      await db
        .update(userSubscription)
        .set({ status: "past_due" })
        .where(eq(userSubscription.userId, userId));

      // Act
      const result = await requestSubscription(userId, newKey());

      // Assert
      expect(result.status).toBe("ready");
    });

    it("sells at the catalog price and builds the recurrent block on the server", async () => {
      // Arrange
      const userId = await seedUserWithBalance();

      // Act
      const result = await requestSubscription(userId, newKey());

      // Assert
      const view = readyView(result);
      expect(view.intent).toMatchObject({
        kind: "subscription",
        amount: PLAN_PRICE_MINOR,
        subscriptionId: planId,
      });
      const widget = widgetOf(result);
      expect(widget).toMatchObject({
        amount: PLAN_PRICE_MAJOR,
        description: "Standard IT",
        data: {
          planName: planCode,
          CloudPayments: { recurrent: { interval: "Month", period: 1 } },
        },
      });
    });

    it("refuses a plan to an account whose balance is not in RUB and inserts no row", async () => {
      // Arrange
      await seedCurrency("USD");
      const userId = await seedUserInCurrency({ currencyCode: "USD" });

      // Act
      const result = await requestSubscription(userId, newKey());

      // Assert
      expect(result).toEqual({ status: "invalid_plan" });
      expect(await intentRowsOf(userId)).toHaveLength(0);
    });

    it("lets a past_due account buy, activates the new row and leaves the old one past_due", async () => {
      // Arrange
      const userId = await seedSubscriber();
      await db
        .update(userSubscription)
        .set({ status: "past_due" })
        .where(eq(userSubscription.userId, userId));
      const created = await requestSubscription(userId, newKey());
      const data = JSON.stringify(widgetOf(created).data);

      // Act
      await deliver("check", {
        AccountId: userId,
        Amount: PLAN_PRICE_MAJOR,
        Currency: "RUB",
        Data: data,
      });
      await deliver("pay", {
        AccountId: userId,
        TransactionId: 6003,
        Amount: PLAN_PRICE_MAJOR,
        Currency: "RUB",
        Data: data,
        SubscriptionId: `sub_${randomUUID()}`,
        Token: "tok_integration",
        CardLastFour: "4242",
        CardType: "Visa",
      });

      // Assert: pins what the pay webhook does today. It cancels only rows
      // that are `active`, so the `past_due` row stays as it was, with its
      // card token and provider subscription.
      const rows = await readUserSubscriptions(userId);
      expect(rows).toHaveLength(2);
      expect(rows.filter((row) => row.status === "active")).toHaveLength(1);
      expect(rows.find((row) => row.status === "active")?.subscriptionId).toBe(
        planId
      );
      const oldRows = rows.filter((row) => row.status !== "active");
      expect(oldRows).toHaveLength(1);
      expect(oldRows[0]).toMatchObject({
        status: "past_due",
        cancelledAt: null,
      });
    });

    it("answers invalid_plan for an unknown code", async () => {
      // Arrange
      const userId = await seedUserWithBalance();

      // Act
      const result = await createPaymentIntent({
        userId,
        idempotencyKey: newKey(),
        request: { kind: "subscription", planCode: "no_such_plan" },
        isTopupEnabled: false,
      });

      // Assert
      expect(result).toEqual({ status: "invalid_plan" });
    });
  });

  describe("the webhooks fed with the returned data", () => {
    it("credits a top-up through check and pay, and the status shows it", async () => {
      // Arrange
      const userId = await seedSubscriber();
      const created = await requestTopup(userId, newKey());
      const data = JSON.stringify(widgetOf(created).data);
      const intentId = readyView(created).intent.id;

      // Act
      const checkAnswer = await deliver("check", {
        AccountId: userId,
        Amount: TOPUP_MAJOR,
        Currency: "RUB",
        Data: data,
      });
      const payAnswer = await deliver("pay", {
        AccountId: userId,
        TransactionId: 6001,
        Amount: TOPUP_MAJOR,
        Currency: "RUB",
        Data: data,
      });
      const status = await getPaymentIntentStatus({ userId, intentId });

      // Assert
      expect(checkAnswer).toEqual({ code: 0 });
      expect(payAnswer).toEqual({ code: 0 });
      expect((await readBalance(userId)).topupAmount).toBe(TOPUP_MINOR);
      expect(status).toMatchObject({
        result: "found",
        status: "succeeded",
        subscription: null,
        balance: { topupAmount: TOPUP_MINOR },
      });
    });

    it("activates a subscription through check and pay, and the status shows it", async () => {
      // Arrange
      const userId = await seedUserWithBalance();
      const created = await requestSubscription(userId, newKey());
      const data = JSON.stringify(widgetOf(created).data);
      const intentId = readyView(created).intent.id;
      const subscriptionExternalId = `sub_${randomUUID()}`;

      // Act
      const checkAnswer = await deliver("check", {
        AccountId: userId,
        Amount: PLAN_PRICE_MAJOR,
        Currency: "RUB",
        Data: data,
      });
      const payAnswer = await deliver("pay", {
        AccountId: userId,
        TransactionId: 6002,
        Amount: PLAN_PRICE_MAJOR,
        Currency: "RUB",
        Data: data,
        SubscriptionId: subscriptionExternalId,
        Token: "tok_integration",
        CardLastFour: "4242",
        CardType: "Visa",
      });
      const status = await getPaymentIntentStatus({ userId, intentId });

      // Assert
      expect(checkAnswer).toEqual({ code: 0 });
      expect(payAnswer).toEqual({ code: 0 });
      const rows = await readUserSubscriptions(userId);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        status: "active",
        subscriptionId: planId,
      });
      expect(status).toMatchObject({
        result: "found",
        status: "succeeded",
        subscription: { planCode, state: "active" },
        balance: { subscriptionAmount: PLAN_PRICE_MINOR },
      });
    });
  });

  describe("GET /payment-intents/{intentId}", () => {
    it("reads an overdue pending intent as expired and writes nothing", async () => {
      // Arrange
      const userId = await seedSubscriber();
      const created = await requestTopup(userId, newKey());
      const intentId = readyView(created).intent.id;
      await db
        .update(paymentIntent)
        .set({ expiresAt: new Date(Date.now() - 1000) })
        .where(eq(paymentIntent.id, intentId));
      const before = await readPaymentIntent(intentId);

      // Act
      const status = await getPaymentIntentStatus({ userId, intentId });

      // Assert
      expect(status).toMatchObject({ result: "found", status: "expired" });
      const after = await readPaymentIntent(intentId);
      expect(after.status).toBe("pending");
      expect(after.updatedAt).toEqual(before.updatedAt);
    });

    it("answers not_found for another user's intent", async () => {
      // Arrange
      const owner = await seedSubscriber();
      const stranger = await seedSubscriber();
      const created = await requestTopup(owner, newKey());

      // Act
      const status = await getPaymentIntentStatus({
        userId: stranger,
        intentId: readyView(created).intent.id,
      });

      // Assert
      expect(status).toEqual({ result: "not_found" });
    });

    it("maps a failure that a signed fail webhook recorded to a code", async () => {
      // Arrange
      const userId = await seedSubscriber();
      const created = await requestTopup(userId, newKey());
      const intentId = readyView(created).intent.id;

      // Act
      await deliver("fail", {
        AccountId: userId,
        TransactionId: 7001,
        Amount: TOPUP_MAJOR,
        Currency: "RUB",
        Reason: "Do not honor",
        ReasonCode: 5005,
        Data: JSON.stringify(widgetOf(created).data),
      });
      const status = await getPaymentIntentStatus({ userId, intentId });

      // Assert
      expect(status).toMatchObject({
        result: "found",
        status: "failed",
        failureCode: "declined",
      });
    });
  });
});
