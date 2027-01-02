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

import { buildReceipt } from "@/lib/payments/cloudpayments-widget";
import { db } from "@/server/db/connection";
import {
  subscriptionDiscount,
  subscriptionPrice,
  user,
  userSubscription,
} from "@/server/db/schema";
import { acceptDiscount } from "@/server/modules/subscription/discount/accept-discount";
import { reconcileDiscounts } from "@/server/modules/subscription/discount/reconcile-discounts";
import { resumeSubscription } from "@/server/modules/subscription/resume-subscription";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
  seedPaymentIntent,
} from "@/tests/integration/helpers";
import {
  deliver,
  type SeededPlan,
  seedPricedPlan,
} from "@/tests/integration/subscription-scenarios";

import {
  arrangeSubscriber,
  chargeOf,
  DISCOUNTED,
  DISCOUNTED_MINOR,
  type FakeProvider,
  FULL,
  makeRecurrent,
  pay,
  type Recurrent,
  readDiscount,
  type Subscriber,
  startProvider,
} from "./discount-scenarios";

const HOUR_MS = 60 * 60 * 1000;

let plan: SeededPlan;
let provider: FakeProvider;

const setDiscount = async (
  userId: string,
  values: Partial<typeof subscriptionDiscount.$inferInsert>
): Promise<void> => {
  await db
    .update(subscriptionDiscount)
    .set(values)
    .where(eq(subscriptionDiscount.userId, userId));
};

/** As if the last attempt had been an hour ago. */
const rest = (userId: string): Promise<void> =>
  setDiscount(userId, { updatedAt: new Date(Date.now() - HOUR_MS) });

const setRow = async (
  { row }: Subscriber,
  values: Partial<typeof userSubscription.$inferInsert>
): Promise<void> => {
  await db
    .update(userSubscription)
    .set(values)
    .where(eq(userSubscription.id, row.id));
};

const recurrentOf = (id: string): Recurrent => {
  const found = provider.recurrents.get(id);
  if (!found) {
    throw new Error(`No recurrent ${id}`);
  }
  return found;
};

/** A subscriber whose accept got no answer, an hour ago. */
const arrangePending = async (
  mode: "lost" | "timeout" = "lost"
): Promise<Subscriber> => {
  const subscriber = await arrangeSubscriber(provider, plan);
  provider.updateMode = mode;
  await acceptDiscount(subscriber.userId);
  provider.updateMode = "ok";
  await rest(subscriber.userId);
  return subscriber;
};

/** A subscriber whose three discounted charges are made. */
const arrangeRestoring = async (): Promise<Subscriber> => {
  const subscriber = await arrangeSubscriber(provider, plan);
  await acceptDiscount(subscriber.userId);
  await setDiscount(subscriber.userId, {
    status: "restoring",
    usedCharges: 3,
  });
  return subscriber;
};

const alertsOf = (key: string): unknown[] =>
  vi
    .mocked(console.error)
    .mock.calls.filter(
      ([label, fields]) => label === "[ops-alert]" && fields?.key === key
    );

describe("the hourly job of the retention discount", () => {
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

  it("returns the price in one run and finishes in the next", async () => {
    // Arrange
    const { userId, externalId } = await arrangeRestoring();
    const email = (await db.select().from(user).where(eq(user.id, userId)))[0]
      .email;
    provider.updates.length = 0;

    // Act
    await reconcileDiscounts();
    const between = (await readDiscount(userId)).status;
    await reconcileDiscounts();

    // Assert
    expect(between).toBe("restoring");
    expect((await readDiscount(userId)).status).toBe("finished");
    expect(provider.updates).toEqual([
      {
        Id: externalId,
        Amount: FULL,
        CustomerReceipt: buildReceipt(plan.code, FULL, email),
      },
    ]);
  });

  it("sends the discounted amount of a lost attempt", async () => {
    // Arrange
    const { userId, externalId } = await arrangePending();

    // Act
    const result = await reconcileDiscounts();

    // Assert
    expect(result.failedCount).toBe(0);
    expect(recurrentOf(externalId).Amount).toBe(DISCOUNTED);
    expect((await readDiscount(userId)).status).toBe("active");
  });

  it("finds an unanswered attempt applied and sends nothing", async () => {
    // Arrange
    const { userId } = await arrangePending("timeout");
    const updates = provider.updates.length;

    // Act
    await reconcileDiscounts();

    // Assert
    expect(provider.updates).toHaveLength(updates);
    expect((await readDiscount(userId)).status).toBe("active");
  });

  it("leaves a recent attempt alone", async () => {
    // Arrange
    const { userId, externalId } = await arrangePending();
    await setDiscount(userId, { updatedAt: new Date() });

    // Act
    await reconcileDiscounts();

    // Assert
    expect(recurrentOf(externalId).Amount).toBe(FULL);
    expect((await readDiscount(userId)).status).toBe("pending");
  });

  it("forgets a discount the provider refuses", async () => {
    // Arrange
    const { userId } = await arrangePending();
    provider.updateMode = "refuse";

    // Act
    await reconcileDiscounts();

    // Assert
    expect(await readDiscount(userId)).toBeUndefined();
  });

  it.each([
    [0, false],
    [1, true],
  ])(
    "with %i charges used, keeps the row of an ended recurrent: %s",
    async (usedCharges, isKept) => {
      // Arrange
      const { userId, externalId } = await arrangePending();
      await setDiscount(userId, { usedCharges });
      recurrentOf(externalId).Status = "Rejected";
      const updates = provider.updates.length;

      // Act
      const result = await reconcileDiscounts();

      // Assert
      expect(result.failedCount).toBe(0);
      expect((await readDiscount(userId)) !== undefined).toBe(isKept);
      expect(provider.updates).toHaveLength(updates);
    }
  );

  it("counts a refusal of a pending discount with charges used", async () => {
    // Arrange
    const { userId } = await arrangePending();
    await setDiscount(userId, { usedCharges: 1 });
    provider.updateMode = "refuse";

    // Act
    const result = await reconcileDiscounts();

    // Assert
    expect(result.failedCount).toBe(1);
    expect((await readDiscount(userId)).status).toBe("pending");
  });

  it("stops a recurrent that charges for a cancelled subscription and keeps the discount", async () => {
    // Arrange
    const subscriber = await arrangePending();
    await setRow(subscriber, { cancelAtPeriodEnd: true });

    // Act
    await reconcileDiscounts();

    // Assert
    expect(recurrentOf(subscriber.externalId).Status).toBe("Cancelled");
    expect((await readDiscount(subscriber.userId)).status).toBe("pending");
  });

  it("stops the recurrent of a closed subscription and finishes", async () => {
    // Arrange: a deleted account has its rows closed.
    const subscriber = await arrangeRestoring();
    await db
      .update(user)
      .set({ deletedAt: new Date() })
      .where(eq(user.id, subscriber.userId));
    await setRow(subscriber, { status: "cancelled" });

    // Act
    await reconcileDiscounts();

    // Assert
    expect(recurrentOf(subscriber.externalId).Status).toBe("Cancelled");
    expect((await readDiscount(subscriber.userId)).status).toBe("finished");
  });

  it("sees a full refund that crossed its update", async () => {
    // Arrange
    const subscriber = await arrangeSubscriber(provider, plan);
    const { userId, externalId } = subscriber;
    await acceptDiscount(userId);
    const charge = chargeOf(DISCOUNTED, 3);
    await pay(subscriber, plan, charge);
    await setDiscount(userId, { status: "restoring", usedCharges: 3 });
    provider.onUpdate = async () => {
      provider.onUpdate = undefined;
      await deliver("refund", {
        AccountId: userId,
        Amount: DISCOUNTED_MINOR / 100,
        TransactionId: 7001,
        PaymentTransactionId: charge.transactionId,
      });
    };

    // Act
    await reconcileDiscounts();
    const afterFirst = recurrentOf(externalId).Status;
    await reconcileDiscounts();

    // Assert
    expect(afterFirst).toBe("Cancelled");
    expect((await readDiscount(userId)).status).toBe("finished");
  });

  it("stops the old recurrent an update revived before the process died", async () => {
    // Arrange: cancelled and resumed during an update that brought the old one
    // back, with nobody left to look again.
    const subscriber = await arrangePending();
    const { userId, externalId } = subscriber;
    await seedPaymentIntent({
      userId,
      kind: "subscription",
      amount: 99_900,
      status: "succeeded",
      externalSubscriptionId: externalId,
    });
    provider.recurrents.set(
      "sc_resumed",
      makeRecurrent({
        Id: "sc_resumed",
        AccountId: userId,
        Amount: DISCOUNTED,
      })
    );
    await setRow(subscriber, { externalSubscriptionId: "sc_resumed" });

    // Act
    await reconcileDiscounts();

    // Assert
    expect(recurrentOf(externalId).Status).toBe("Cancelled");
    expect(recurrentOf("sc_resumed").Status).toBe("Active");
    expect(alertsOf("discount-stray-recurrent")).toHaveLength(1);
  });

  it.each([
    ["never charged", 0, null, "Active"],
    ["charged a minute ago", 1, 60 * 1000, "Active"],
    ["charged long ago", 1, 48 * HOUR_MS, "Active"],
  ] as const)(
    "only alerts about a recurrent it knows nothing of, %s",
    async (_case, count, age, status) => {
      // Arrange
      const { userId } = await arrangePending();
      provider.recurrents.set(
        "sc_unknown",
        makeRecurrent({
          Id: "sc_unknown",
          AccountId: userId,
          SuccessfulTransactionsNumber: count,
          LastTransactionDateIso:
            age === null
              ? null
              : new Date(Date.now() - age).toISOString().slice(0, 19),
        })
      );

      // Act
      await reconcileDiscounts();

      // Assert
      expect(recurrentOf("sc_unknown").Status).toBe(status);
      expect(alertsOf("discount-stray-recurrent")).toHaveLength(1);
    }
  );

  it("leaves a recorded recurrent charged a minute ago to its pay", async () => {
    // Arrange
    const { userId } = await arrangePending();
    await seedPaymentIntent({
      userId,
      kind: "subscription",
      amount: 99_900,
      status: "succeeded",
      externalSubscriptionId: "sc_recorded",
    });
    provider.recurrents.set(
      "sc_recorded",
      makeRecurrent({
        Id: "sc_recorded",
        AccountId: userId,
        SuccessfulTransactionsNumber: 1,
        LastTransactionDateIso: new Date().toISOString().slice(0, 19),
      })
    );

    // Act
    await reconcileDiscounts();

    // Assert
    expect(recurrentOf("sc_recorded").Status).toBe("Active");
    expect(alertsOf("discount-stray-recurrent")).toHaveLength(1);
  });

  it("finishes nothing on a refund that closes the row after the update", async () => {
    // Arrange: the refund has stopped the recurrent, the update brings it back
    // and looks at a row the refund has not closed yet.
    const subscriber = await arrangeSubscriber(provider, plan);
    const { userId, externalId } = subscriber;
    await acceptDiscount(userId);
    const charge = chargeOf(DISCOUNTED, 3);
    await pay(subscriber, plan, charge);
    await setDiscount(userId, { status: "restoring", usedCharges: 3 });
    let stopped!: () => void;
    let resume!: () => void;
    const isStopped = new Promise<void>((resolve) => {
      stopped = resolve;
    });
    const isUpdateDone = new Promise<void>((resolve) => {
      resume = resolve;
    });
    let refunded: Promise<number> | undefined;
    provider.onUpdate = async () => {
      provider.onUpdate = undefined;
      provider.onCancel = async () => {
        provider.onCancel = undefined;
        stopped();
        await isUpdateDone;
      };
      refunded = deliver("refund", {
        AccountId: userId,
        Amount: DISCOUNTED_MINOR / 100,
        TransactionId: 7002,
        PaymentTransactionId: charge.transactionId,
      });
      await isStopped;
    };

    // Act
    await reconcileDiscounts();
    resume();
    await refunded;
    const between = {
      recurrent: recurrentOf(externalId).Status,
      discount: (await readDiscount(userId)).status,
    };
    await reconcileDiscounts();

    // Assert
    expect(between).toEqual({ recurrent: "Active", discount: "restoring" });
    expect(recurrentOf(externalId).Status).toBe("Cancelled");
    expect((await readDiscount(userId)).status).toBe("finished");
  });

  it("does not stop a recurrent a resume kept while it was being read", async () => {
    // Arrange
    const subscriber = await arrangePending();
    await setRow(subscriber, { cancelAtPeriodEnd: true });
    provider.onGet = async () => {
      provider.onGet = undefined;
      await resumeSubscription(subscriber.userId);
    };

    // Act
    await reconcileDiscounts();

    // Assert
    expect(recurrentOf(subscriber.externalId).Status).toBe("Active");
    expect((await readDiscount(subscriber.userId)).status).toBe("pending");
  });

  it("keeps the discount a resume is using", async () => {
    // Arrange: the old recurrent is over and a run comes during the create.
    const subscriber = await arrangePending();
    await setRow(subscriber, {
      cancelAtPeriodEnd: true,
      cardToken: "token",
    });
    recurrentOf(subscriber.externalId).Status = "Cancelled";
    provider.onCreate = async () => {
      await reconcileDiscounts();
    };

    // Act
    const result = await resumeSubscription(subscriber.userId);

    // Assert
    expect(result.outcome).toBe("resumed");
    expect(provider.creates).toEqual([
      expect.objectContaining({ Amount: DISCOUNTED }),
    ]);
    expect((await readDiscount(subscriber.userId)).status).toBe("active");
  });

  it("claims the discount before a resume creates its recurrent", async () => {
    // Arrange
    const subscriber = await arrangePending();
    const { userId } = subscriber;
    await setRow(subscriber, { cancelAtPeriodEnd: true, cardToken: "token" });
    recurrentOf(subscriber.externalId).Status = "Cancelled";
    const before = (await readDiscount(userId)).updatedAt;
    let during: Date | undefined;
    provider.onCreate = async () => {
      during = (await readDiscount(userId)).updatedAt;
    };

    // Act
    await resumeSubscription(userId);

    // Assert
    expect(during?.getTime()).toBeGreaterThan(before.getTime());
  });

  it("brings a resumed recurrent to the full price when the row is gone", async () => {
    // Arrange
    const subscriber = await arrangePending();
    const { userId } = subscriber;
    await setRow(subscriber, { cancelAtPeriodEnd: true, cardToken: "token" });
    recurrentOf(subscriber.externalId).Status = "Cancelled";
    provider.onCreate = async () => {
      await db
        .delete(subscriptionDiscount)
        .where(eq(subscriptionDiscount.userId, userId));
    };

    // Act
    await resumeSubscription(userId);

    // Assert
    const charging = [...provider.recurrents.values()].filter(
      ({ Status }) => Status === "Active"
    );
    expect(charging).toEqual([expect.objectContaining({ Amount: FULL })]);
  });

  it.each(["pending", "restoring"] as const)(
    "breaks nothing when two runs meet a %s discount",
    async (status) => {
      // Arrange
      const { userId } =
        status === "pending"
          ? await arrangePending()
          : await arrangeRestoring();

      // Act
      const results = await Promise.all([
        reconcileDiscounts(),
        reconcileDiscounts(),
      ]);
      await reconcileDiscounts();

      // Assert
      expect(results.map(({ failedCount }) => failedCount)).toEqual([0, 0]);
      expect((await readDiscount(userId)).status).toBe(
        status === "pending" ? "active" : "finished"
      );
    }
  );

  it("goes on past a row that fails and sends it to the back", async () => {
    // Arrange
    const failing = await arrangePending();
    const other = await arrangePending();
    provider.silent.add(failing.userId);

    // Act
    const result = await reconcileDiscounts();

    // Assert
    expect(result).toMatchObject({ processed: 1, failedCount: 1 });
    expect((await readDiscount(other.userId)).status).toBe("active");
    const marked = await readDiscount(failing.userId);
    expect(marked.status).toBe("pending");
    expect(Date.now() - marked.updatedAt.getTime()).toBeLessThan(HOUR_MS / 2);
  });

  it("leaves what does not fit in its time for the next run", async () => {
    // Arrange
    await arrangePending();

    // Act
    const result = await reconcileDiscounts({ timeBudgetMs: 1 });

    // Assert
    expect(result).toEqual({
      processed: 0,
      failedCount: 0,
      deferredCount: 1,
    });
  });
});
