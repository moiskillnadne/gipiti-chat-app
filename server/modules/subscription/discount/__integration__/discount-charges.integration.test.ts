import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { db } from "@/server/db/connection";
import {
  paymentIntent,
  subscriptionDiscount,
  subscriptionPrice,
  user,
  userSubscription,
} from "@/server/db/schema";
import { getCardPayments } from "@/server/modules/billing/payment-history";
import { listCardPaymentsPage } from "@/server/modules/billing/queries/list-card-payments-page";
import { sumNetCardPaymentsMinor } from "@/server/modules/billing/queries/sum-net-card-payments";
import { acceptDiscount } from "@/server/modules/subscription/discount/accept-discount";
import {
  closeDatabaseConnection,
  readBalance,
  readTransactions,
  resetMoneyTables,
  seedCurrency,
  seedUserWithBalance,
} from "@/tests/integration/helpers";
import {
  deliver,
  payPayload,
  readSubscriptionRow,
  type SeededPlan,
  seedPricedPlan,
} from "@/tests/integration/subscription-scenarios";

import {
  arrangeSubscriber,
  type Charge,
  chargeOf,
  DISCOUNTED,
  DISCOUNTED_MINOR,
  type FakeProvider,
  FULL,
  FULL_MINOR,
  pay,
  readDiscount,
  recurrent,
  type Subscriber,
  startProvider,
} from "./discount-scenarios";

let plan: SeededPlan;
let provider: FakeProvider;

const arrangeDiscounted = async (): Promise<Subscriber> => {
  const subscriber = await arrangeSubscriber(provider, plan);
  await acceptDiscount(subscriber.userId);
  return subscriber;
};

/** The alerts written for a payment problem. */
const alertsOf = (problem: string): unknown[] =>
  vi
    .mocked(console.error)
    .mock.calls.filter(
      ([label, fields]) =>
        label === "[ops-alert]" && fields?.problem === problem
    );

const readCounter = async (userId: string) => {
  const { status, usedCharges } = await readDiscount(userId);
  return { status, usedCharges };
};

const resetsOf = async (userId: string) =>
  (await readTransactions(userId)).filter((row) => row.type !== "refund");

const cardSumOf = async (userId: string): Promise<number> =>
  await sumNetCardPaymentsMinor(userId);

const intentOf = async (transactionId: number) => {
  const [intent] = await db
    .select()
    .from(paymentIntent)
    .where(eq(paymentIntent.externalTransactionId, String(transactionId)));
  return intent;
};

const refund = async (
  { userId }: Subscriber,
  charge: Charge,
  amount: number,
  refundId: number
): Promise<number> =>
  await deliver("refund", {
    AccountId: userId,
    Amount: amount,
    TransactionId: refundId,
    PaymentTransactionId: charge.transactionId,
  });

type Order = "pay first" | "recurrent first";

const notify = async (
  order: Order,
  subscriber: Subscriber,
  charge: Charge
): Promise<number[]> => {
  const deliveries = [
    () => pay(subscriber, plan, charge),
    () => recurrent(subscriber, charge),
  ];
  if (order === "recurrent first") {
    deliveries.reverse();
  }
  // Each notification comes twice.
  const codes: number[] = [];
  for (const delivery of [...deliveries, ...deliveries]) {
    codes.push(await delivery());
  }
  return codes;
};

describe("charges of a discounted subscription", () => {
  beforeEach(async () => {
    await db.delete(subscriptionPrice);
    await resetMoneyTables();
    await seedCurrency();
    plan = await seedPricedPlan();
    provider = startProvider();
    vi.spyOn(console, "log").mockReturnValue(undefined);
    vi.spyOn(console, "info").mockReturnValue(undefined);
    vi.spyOn(console, "warn").mockReturnValue(undefined);
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete(subscriptionPrice);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it.each(["pay first", "recurrent first"] as const)(
    "counts three charges once each, %s, and credits the full price",
    async (order) => {
      // Arrange
      const subscriber = await arrangeDiscounted();
      const { userId } = subscriber;

      // Act
      const counters: Awaited<ReturnType<typeof readCounter>>[] = [];
      const codes: number[] = [];
      for (const hoursAgo of [9, 6, 3]) {
        const charge = chargeOf(DISCOUNTED, hoursAgo);
        codes.push(...(await notify(order, subscriber, charge)));
        counters.push(await readCounter(userId));
      }

      // Assert
      expect(new Set(codes)).toEqual(new Set([0]));
      expect(counters).toEqual([
        { status: "active", usedCharges: 1 },
        { status: "active", usedCharges: 2 },
        { status: "restoring", usedCharges: 3 },
      ]);
      expect((await readBalance(userId)).subscriptionAmount).toBe(FULL_MINOR);
      expect(
        (await resetsOf(userId)).map((row) => [
          row.subscriptionBalanceAfter,
          row.metadata?.chargedMinor,
        ])
      ).toEqual(
        Array.from({ length: 3 }, () => [FULL_MINOR, DISCOUNTED_MINOR])
      );
      expect(
        (await readSubscriptionRow(subscriber.row.id)).lastPaymentAmount
      ).toBe(DISCOUNTED_MINOR);
      expect(await cardSumOf(userId)).toBe(3 * DISCOUNTED_MINOR);
      expect(
        (await getCardPayments({ userId })).map((row) => row.chargedMinor)
      ).toEqual(Array.from({ length: 3 }, () => DISCOUNTED_MINOR));
      const page = await listCardPaymentsPage({
        userId,
        limit: 5,
        after: null,
      });
      expect(page.rows.map((row) => row.chargedMinor)).toEqual(
        Array.from({ length: 3 }, () => DISCOUNTED_MINOR)
      );
    }
  );

  it("writes what was paid and what was credited on the intent", async () => {
    // Arrange
    const subscriber = await arrangeDiscounted();
    const charge = chargeOf(DISCOUNTED, 3);

    // Act
    await notify("pay first", subscriber, charge);

    // Assert
    const intent = await intentOf(charge.transactionId);
    expect(intent.amount).toBe(DISCOUNTED_MINOR);
    expect(intent.metadata?.creditedMinor).toBe(FULL_MINOR);
  });

  it("is corrected by pay when recurrent said the full price", async () => {
    // Arrange
    const subscriber = await arrangeDiscounted();
    const { userId } = subscriber;
    const charge = chargeOf(DISCOUNTED, 3);

    // Act
    await recurrent(subscriber, { ...charge, amount: FULL });
    const before = await readCounter(userId);
    await pay(subscriber, plan, charge);
    await pay(subscriber, plan, charge);

    // Assert
    expect(before.usedCharges).toBe(0);
    expect(await readCounter(userId)).toEqual({
      status: "active",
      usedCharges: 1,
    });
    const [reset] = await resetsOf(userId);
    expect(reset.metadata?.chargedMinor).toBe(DISCOUNTED_MINOR);
    expect(await cardSumOf(userId)).toBe(DISCOUNTED_MINOR);
  });

  it("gives the third charge back when pay says recurrent's discounted price was full", async () => {
    // Arrange
    const subscriber = await arrangeDiscounted();
    const { userId } = subscriber;
    await notify("pay first", subscriber, chargeOf(DISCOUNTED, 9));
    await notify("pay first", subscriber, chargeOf(DISCOUNTED, 6));
    const third = chargeOf(FULL, 3);

    // Act
    await recurrent(subscriber, { ...third, amount: DISCOUNTED });
    const before = await readCounter(userId);
    await pay(subscriber, plan, third);
    await pay(subscriber, plan, third);

    // Assert
    expect(before).toEqual({ status: "restoring", usedCharges: 3 });
    expect(await readCounter(userId)).toEqual({
      status: "pending",
      usedCharges: 2,
    });
    const resets = await resetsOf(userId);
    expect(resets.at(-1)?.metadata?.chargedMinor).toBeUndefined();
    expect(await cardSumOf(userId)).toBe(2 * DISCOUNTED_MINOR + FULL_MINOR);
  });

  it("does not count a full-price charge, which may have left early", async () => {
    // Arrange
    const subscriber = await arrangeDiscounted();

    // Act
    await notify("pay first", subscriber, chargeOf(FULL, 3));

    // Assert
    expect(await readCounter(subscriber.userId)).toEqual({
      status: "active",
      usedCharges: 0,
    });
    expect(await cardSumOf(subscriber.userId)).toBe(FULL_MINOR);
  });

  it.each(["pay first", "recurrent first"] as const)(
    "accepts a fourth discounted charge without counting it, %s",
    async (order) => {
      // Arrange
      const subscriber = await arrangeDiscounted();
      for (const hoursAgo of [12, 9, 6]) {
        await notify(order, subscriber, chargeOf(DISCOUNTED, hoursAgo));
      }

      // Act
      await notify(order, subscriber, chargeOf(DISCOUNTED, 3));

      // Assert
      expect(await readCounter(subscriber.userId)).toEqual({
        status: "restoring",
        usedCharges: 3,
      });
      const resets = await resetsOf(subscriber.userId);
      expect(resets).toHaveLength(4);
      expect(resets[3].metadata?.isBeyondDiscount).toBe(true);
      expect(alertsOf("extra_discounted_charge")).toHaveLength(1);
    }
  );

  it.each(["pending", "finished"] as const)(
    "takes the discounted price while the discount is %s",
    async (status) => {
      // Arrange
      const subscriber = await arrangeDiscounted();
      const { userId, externalId } = subscriber;
      await db
        .update(subscriptionDiscount)
        .set({ status, usedCharges: status === "finished" ? 3 : 0 })
        .where(eq(subscriptionDiscount.userId, userId));
      const charge = chargeOf(DISCOUNTED, 3);

      // Act
      const checked = await deliver("check", {
        ...payPayload({
          userId,
          plan,
          externalId,
          transactionId: charge.transactionId,
        }),
        Amount: DISCOUNTED,
      });
      const paid = await pay(subscriber, plan, charge);

      // Assert
      expect([checked, paid]).toEqual([0, 0]);
      expect((await readBalance(userId)).subscriptionAmount).toBe(FULL_MINOR);
      expect(await readCounter(userId)).toEqual(
        status === "finished"
          ? { status: "restoring", usedCharges: 3 }
          : { status: "active", usedCharges: 1 }
      );
      expect(alertsOf("extra_discounted_charge")).toHaveLength(
        status === "finished" ? 1 : 0
      );
    }
  );

  it("answers a repeated pay after the row moved to another recurrent", async () => {
    // Arrange
    const subscriber = await arrangeDiscounted();
    const charge = chargeOf(DISCOUNTED, 3);
    await pay(subscriber, plan, charge);
    await db
      .update(userSubscription)
      .set({ externalSubscriptionId: "sc_resumed" })
      .where(eq(userSubscription.id, subscriber.row.id));

    // Act
    const code = await pay(subscriber, plan, charge);

    // Assert
    expect(code).toBe(0);
    expect(await resetsOf(subscriber.userId)).toHaveLength(1);
    expect((await readDiscount(subscriber.userId)).usedCharges).toBe(1);
  });

  it("takes a discounted price only from the recurrent of the discount", async () => {
    // Arrange
    const subscriber = await arrangeDiscounted();
    const other = await arrangeSubscriber(provider, plan);
    const charge = chargeOf(DISCOUNTED, 3);
    const check = (userId: string, externalId?: string) =>
      deliver("check", {
        ...payPayload({
          userId,
          plan,
          externalId: externalId ?? "",
          transactionId: charge.transactionId,
        }),
        Amount: DISCOUNTED,
        SubscriptionId: externalId,
      });

    // Act
    const codes = {
      own: await check(subscriber.userId, subscriber.externalId),
      withoutRecurrent: await check(subscriber.userId),
      anotherRecurrent: await check(subscriber.userId, "sc_other"),
      anotherUsers: await check(other.userId, subscriber.externalId),
      payWithoutRecurrent: await pay(
        { ...subscriber, externalId: "" },
        plan,
        charge
      ),
      payAnotherUsers: await pay(other, plan, charge),
    };

    // Assert
    expect(codes).toEqual({
      own: 0,
      withoutRecurrent: 12,
      anotherRecurrent: 12,
      anotherUsers: 12,
      payWithoutRecurrent: 13,
      payAnotherUsers: 13,
    });
    expect(await resetsOf(other.userId)).toHaveLength(0);
  });

  it("declines a discounted purchase of a user with no discount", async () => {
    // Arrange
    const userId = await seedUserWithBalance();

    // Act
    const code = await deliver("check", {
      ...payPayload({ userId, plan, externalId: "new", transactionId: 1 }),
      Amount: DISCOUNTED,
    });

    // Assert
    expect(code).toBe(12);
  });

  it("credits nothing to a deleted account and counts nothing", async () => {
    // Arrange
    const subscriber = await arrangeDiscounted();
    const { userId, row } = subscriber;
    await db
      .update(user)
      .set({ deletedAt: new Date() })
      .where(eq(user.id, userId));
    await db
      .update(userSubscription)
      .set({ status: "cancelled" })
      .where(eq(userSubscription.id, row.id));

    // Act
    const code = await pay(subscriber, plan, chargeOf(DISCOUNTED, 3));

    // Assert
    expect(code).toBe(0);
    expect(await resetsOf(userId)).toHaveLength(0);
    expect((await readDiscount(userId)).usedCharges).toBe(0);
  });

  it("takes the whole credit back with a full refund", async () => {
    // Arrange
    const subscriber = await arrangeDiscounted();
    const charge = chargeOf(DISCOUNTED, 3);
    await notify("recurrent first", subscriber, charge);

    // Act
    const code = await refund(subscriber, charge, DISCOUNTED, 9001);

    // Assert
    expect(code).toBe(0);
    expect((await readBalance(subscriber.userId)).subscriptionAmount).toBe(0);
    expect(await cardSumOf(subscriber.userId)).toBe(0);
    expect((await readSubscriptionRow(subscriber.row.id)).status).toBe(
      "cancelled"
    );
  });

  it("takes partial refunds back in proportion, losing nothing", async () => {
    // Arrange
    const subscriber = await arrangeDiscounted();
    const { userId } = subscriber;
    const charge = chargeOf(DISCOUNTED, 3);
    await notify("pay first", subscriber, charge);

    // Act
    await refund(subscriber, charge, 233, 9002);
    const afterFirst = (await readBalance(userId)).subscriptionAmount;
    await refund(subscriber, charge, DISCOUNTED - 233, 9003);

    // Assert
    expect(afterFirst).toBe(FULL_MINOR - 33_300);
    expect((await readBalance(userId)).subscriptionAmount).toBe(0);
  });
});
