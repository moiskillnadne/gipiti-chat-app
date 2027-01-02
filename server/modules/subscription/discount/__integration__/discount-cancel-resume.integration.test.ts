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
  subscriptionDiscount,
  subscriptionPrice,
  userSubscription,
} from "@/server/db/schema";
import { cancelSubscription } from "@/server/modules/subscription/cancel-subscription";
import { acceptDiscount } from "@/server/modules/subscription/discount/accept-discount";
import { resumeSubscription } from "@/server/modules/subscription/resume-subscription";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
} from "@/tests/integration/helpers";
import {
  readSubscriptionRow,
  type SeededPlan,
  seedPricedPlan,
} from "@/tests/integration/subscription-scenarios";

import {
  arrangeSubscriber,
  DISCOUNTED,
  type FakeProvider,
  FULL,
  makeRecurrent,
  readDiscount,
  type Subscriber,
  startProvider,
} from "./discount-scenarios";

let plan: SeededPlan;
let provider: FakeProvider;

/** A subscriber with a saved card, as a purchase leaves one. */
const arrange = async (): Promise<Subscriber> => {
  const subscriber = await arrangeSubscriber(provider, plan);
  await db
    .update(userSubscription)
    .set({ cardToken: "token" })
    .where(eq(userSubscription.id, subscriber.row.id));
  return subscriber;
};

const setDiscount = async (
  userId: string,
  values: Partial<typeof subscriptionDiscount.$inferInsert>
): Promise<void> => {
  await db
    .update(subscriptionDiscount)
    .set(values)
    .where(eq(subscriptionDiscount.userId, userId));
};

/** The recurrents that would charge the card. */
const chargingOf = () =>
  [...provider.recurrents.values()].filter(({ Status }) => Status === "Active");

const alertKeys = (): unknown[] =>
  vi
    .mocked(console.error)
    .mock.calls.filter(([label]) => label === "[ops-alert]")
    .map(([, fields]) => fields?.key);

describe("cancel and resume with the retention discount", () => {
  beforeEach(async () => {
    await db.delete(subscriptionPrice);
    await resetMoneyTables();
    await seedCurrency();
    plan = await seedPricedPlan();
    provider = startProvider();
    vi.spyOn(console, "log").mockReturnValue(undefined);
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

  it("stops the recurrent when the cancel is written before the accept looks again", async () => {
    // Arrange
    const { userId, row } = await arrange();
    provider.onUpdate = async () => {
      provider.onUpdate = undefined;
      await cancelSubscription({ userId });
    };

    // Act
    const outcome = await acceptDiscount(userId);

    // Assert
    expect(outcome).toBe("unknown");
    expect((await readSubscriptionRow(row.id)).cancelAtPeriodEnd).toBe(true);
    expect((await readDiscount(userId)).status).toBe("pending");
    expect(chargingOf()).toEqual([]);
  });

  it("stops the recurrent when the cancel is written after the accept looked again", async () => {
    // Arrange: the cancel has stopped the recurrent and read that it is
    // stopped, then the update brings it back, and only then it writes.
    const { userId, row } = await arrange();
    let finishCancel!: () => void;
    let cancelRead!: () => void;
    const acceptDone = new Promise<void>((resolve) => {
      finishCancel = resolve;
    });
    const cancelHasRead = new Promise<void>((resolve) => {
      cancelRead = resolve;
    });
    let cancelled: ReturnType<typeof cancelSubscription> | undefined;
    provider.onUpdate = async () => {
      provider.onGet = async () => {
        provider.onGet = undefined;
        cancelRead();
        await acceptDone;
      };
      cancelled = cancelSubscription({ userId });
      await cancelHasRead;
    };

    // Act
    const outcome = await acceptDiscount(userId);
    const revived = chargingOf().length;
    finishCancel();
    const result = await cancelled;

    // Assert
    expect([outcome, revived, result?.kind]).toEqual([
      "accepted",
      1,
      "cancelled",
    ]);
    expect((await readSubscriptionRow(row.id)).cancelAtPeriodEnd).toBe(true);
    expect((await readDiscount(userId)).status).toBe("active");
    expect(chargingOf()).toEqual([]);
  });

  it("reads the recurrent once more only when there is a discount", async () => {
    // Arrange
    const plain = await arrange();
    const discounted = await arrange();
    await acceptDiscount(discounted.userId);
    provider.reads.length = 0;

    // Act
    await cancelSubscription({ userId: plain.userId });
    await cancelSubscription({ userId: discounted.userId });

    // Assert
    expect(provider.reads).toEqual([
      plain.externalId,
      discounted.externalId,
      discounted.externalId,
    ]);
  });

  it("stays cancelled and alerts when the second read gets no answer", async () => {
    // Arrange
    const { userId, externalId } = await arrange();
    await acceptDiscount(userId);
    provider.onGet = () => {
      provider.onGet = undefined;
      provider.silent.add(externalId);
      return Promise.resolve();
    };

    // Act
    const result = await cancelSubscription({ userId });

    // Assert
    expect(result.kind).toBe("cancelled");
    expect(alertKeys()).toContain("discount-cancel-unchecked");
  });

  it.each(["active", "pending"] as const)(
    "resumes an %s discount at the discounted price",
    async (status) => {
      // Arrange
      const { userId, row } = await arrange();
      await acceptDiscount(userId);
      await setDiscount(userId, { status, usedCharges: 1 });
      await cancelSubscription({ userId });

      // Act
      const result = await resumeSubscription(userId);

      // Assert
      expect(result.outcome).toBe("resumed");
      expect(provider.creates).toEqual([
        expect.objectContaining({ Amount: DISCOUNTED }),
      ]);
      expect(chargingOf()).toHaveLength(1);
      expect((await readSubscriptionRow(row.id)).externalSubscriptionId).toBe(
        chargingOf()[0].Id
      );
      expect(await readDiscount(userId)).toMatchObject({
        status: "active",
        usedCharges: 1,
      });
    }
  );

  it.each(["restoring", "finished"] as const)(
    "resumes a %s discount at the full price",
    async (status) => {
      // Arrange
      const { userId } = await arrange();
      await acceptDiscount(userId);
      await setDiscount(userId, { status, usedCharges: 3 });
      await cancelSubscription({ userId });

      // Act
      await resumeSubscription(userId);

      // Assert
      expect(provider.creates).toEqual([
        expect.objectContaining({ Amount: FULL }),
      ]);
      expect((await readDiscount(userId)).status).toBe(status);
    }
  );

  it("adopts the recurrent of a create whose answer was lost", async () => {
    // Arrange
    const { userId } = await arrange();
    await acceptDiscount(userId);
    await setDiscount(userId, { status: "pending" });
    await cancelSubscription({ userId });
    provider.createMode = "lost";

    // Act
    const result = await resumeSubscription(userId);

    // Assert
    expect(result.outcome).toBe("resumed");
    expect(provider.creates).toHaveLength(1);
    expect(chargingOf()).toEqual([
      expect.objectContaining({ Amount: DISCOUNTED }),
    ]);
    expect((await readDiscount(userId)).status).toBe("active");
  });

  it("adopts an earlier full-price recurrent and brings it to the discount", async () => {
    // Arrange
    const { userId, row } = await arrange();
    await acceptDiscount(userId);
    await cancelSubscription({ userId });
    const earlier = makeRecurrent({
      Id: "sc_earlier",
      AccountId: userId,
      StartDateIso: row.currentPeriodEnd.toISOString().slice(0, 19),
    });
    provider.recurrents.set(earlier.Id, earlier);

    // Act
    const result = await resumeSubscription(userId);

    // Assert
    expect(result.outcome).toBe("resumed");
    expect(provider.creates).toHaveLength(0);
    expect(chargingOf()).toEqual([
      expect.objectContaining({ Id: "sc_earlier", Amount: DISCOUNTED }),
    ]);
    expect((await readDiscount(userId)).status).toBe("active");
  });

  it("leaves a wrong amount it could not change to the cron", async () => {
    // Arrange
    const { userId, row } = await arrange();
    await acceptDiscount(userId);
    await cancelSubscription({ userId });
    provider.recurrents.set(
      "sc_earlier",
      makeRecurrent({
        Id: "sc_earlier",
        AccountId: userId,
        StartDateIso: row.currentPeriodEnd.toISOString().slice(0, 19),
      })
    );
    provider.updateMode = "lost";

    // Act
    const result = await resumeSubscription(userId);

    // Assert
    expect(result.outcome).toBe("resumed");
    expect((await readDiscount(userId)).status).toBe("pending");
  });

  it("changes no price when the recurrent turns out to be alive", async () => {
    // Arrange
    const { userId, row } = await arrange();
    await acceptDiscount(userId);
    await db
      .update(userSubscription)
      .set({ cancelAtPeriodEnd: true })
      .where(eq(userSubscription.id, row.id));
    const updates = provider.updates.length;

    // Act
    const result = await resumeSubscription(userId);

    // Assert
    expect(result.outcome).toBe("flags_cleared");
    expect(provider.updates).toHaveLength(updates);
    expect(provider.creates).toHaveLength(0);
  });

  it("does not resume once the period is over", async () => {
    // Arrange
    const { userId, row } = await arrange();
    await acceptDiscount(userId);
    await cancelSubscription({ userId });
    await db
      .update(userSubscription)
      .set({ currentPeriodEnd: new Date(0) })
      .where(eq(userSubscription.id, row.id));

    // Act
    const result = await resumeSubscription(userId);

    // Assert
    expect(result.outcome).toBe("expired");
    expect(provider.creates).toHaveLength(0);
  });
});
