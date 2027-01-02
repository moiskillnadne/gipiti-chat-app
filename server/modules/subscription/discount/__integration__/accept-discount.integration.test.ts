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
import { getDiscountOffer } from "@/server/modules/subscription/discount/get-discount-offer";
import { getSubscriptionDiscount } from "@/server/modules/subscription/discount/get-subscription-discount";
import { getUserById } from "@/server/modules/users/queries/get-by-id";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
} from "@/tests/integration/helpers";
import {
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
  FULL_MINOR,
  pay,
  readDiscount,
  startProvider,
} from "./discount-scenarios";

let plan: SeededPlan;
let provider: FakeProvider;

const amountAt = (externalId: string): number | undefined =>
  provider.recurrents.get(externalId)?.Amount;

const emailOf = async (userId: string): Promise<string> =>
  (await getUserById(userId))?.email ?? "";

const cancelLocally = (rowId: string) =>
  db
    .update(userSubscription)
    .set({ cancelAtPeriodEnd: true })
    .where(eq(userSubscription.id, rowId));

describe("accepting the retention discount", () => {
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

  it("offers three discounted charges and changes nothing by offering", async () => {
    // Arrange
    const { userId, row } = await arrangeSubscriber(provider, plan);

    // Act
    const offer = await getDiscountOffer(userId);

    // Assert
    expect(offer).toMatchObject({
      discountedPriceMinor: DISCOUNTED_MINOR,
      fullPriceMinor: FULL_MINOR,
      totalCharges: 3,
    });
    expect(offer?.chargeDates).toHaveLength(3);
    expect(offer?.chargeDates[0]).toEqual(row.nextBillingDate);
    expect(offer?.fullPriceDate.getTime()).toBeGreaterThan(
      offer?.chargeDates[2].getTime() ?? 0
    );
    expect(provider.updates).toHaveLength(0);
  });

  it("changes the recurrent with a receipt of the new amount", async () => {
    // Arrange
    const { userId, externalId, row } = await arrangeSubscriber(provider, plan);

    // Act
    const outcome = await acceptDiscount(userId);

    // Assert
    expect(outcome).toBe("accepted");
    expect(amountAt(externalId)).toBe(DISCOUNTED);
    expect(provider.updates).toEqual([
      {
        Id: externalId,
        Amount: DISCOUNTED,
        CustomerReceipt: buildReceipt(
          plan.code,
          DISCOUNTED,
          await emailOf(userId)
        ),
      },
    ]);
    expect(await getSubscriptionDiscount(row.id)).toMatchObject({
      status: "active",
      chargesLeft: 3,
    });
    expect(await getDiscountOffer(userId)).toBeNull();
    expect(await acceptDiscount(userId)).toBe("already_accepted");
  });

  it("forgets a first attempt the provider refused", async () => {
    // Arrange
    const { userId } = await arrangeSubscriber(provider, plan);
    provider.updateMode = "refuse";

    // Act
    const outcome = await acceptDiscount(userId);

    // Assert
    expect(outcome).toBe("declined");
    expect(await readDiscount(userId)).toBeUndefined();
    expect(await getDiscountOffer(userId)).not.toBeNull();
  });

  it("stays pending without an answer, and a repeat finishes it", async () => {
    // Arrange
    const { userId, externalId } = await arrangeSubscriber(provider, plan);
    provider.updateMode = "lost";

    // Act
    const first = await acceptDiscount(userId);
    const pending = await readDiscount(userId);
    provider.updateMode = "ok";
    const second = await acceptDiscount(userId);

    // Assert
    expect(first).toBe("unknown");
    expect(pending.status).toBe("pending");
    expect(second).toBe("accepted");
    expect(amountAt(externalId)).toBe(DISCOUNTED);
  });

  it("finds an unanswered update applied and sends no second one", async () => {
    // Arrange
    const { userId } = await arrangeSubscriber(provider, plan);
    provider.updateMode = "timeout";

    // Act
    const first = await acceptDiscount(userId);
    provider.updateMode = "refuse";
    const second = await acceptDiscount(userId);

    // Assert
    expect([first, second]).toEqual(["unknown", "accepted"]);
    expect(provider.updates).toHaveLength(1);
  });

  it("keeps the row when a repeat is refused after an unanswered attempt", async () => {
    // Arrange
    const { userId } = await arrangeSubscriber(provider, plan);
    provider.updateMode = "lost";
    await acceptDiscount(userId);
    provider.updateMode = "refuse";

    // Act
    const outcome = await acceptDiscount(userId);

    // Assert
    expect(outcome).toBe("unknown");
    expect((await readDiscount(userId)).status).toBe("pending");
  });

  it("sends nothing to a recurrent the provider already ended", async () => {
    // Arrange
    const { userId, externalId } = await arrangeSubscriber(provider, plan);
    const ended = provider.recurrents.get(externalId);
    Object.assign(ended ?? {}, { Status: "Cancelled" });

    // Act
    const outcome = await acceptDiscount(userId);

    // Assert
    expect(outcome).toBe("not_eligible");
    expect(await readDiscount(userId)).toBeUndefined();
    expect(provider.updates).toHaveLength(0);
    expect(ended?.Status).toBe("Cancelled");
  });

  it("makes one discount of two accepts at once", async () => {
    // Arrange
    const { userId, externalId } = await arrangeSubscriber(provider, plan);

    // Act
    const outcomes = await Promise.all([
      acceptDiscount(userId),
      acceptDiscount(userId),
    ]);

    // Assert
    expect(outcomes).toContain("accepted");
    expect(
      outcomes.every((outcome) =>
        ["accepted", "already_accepted"].includes(outcome)
      )
    ).toBe(true);
    expect((await readDiscount(userId)).status).toBe("active");
    expect(amountAt(externalId)).toBe(DISCOUNTED);
  });

  it("counts a charge that arrives while the accept is on its way", async () => {
    // Arrange
    const subscriber = await arrangeSubscriber(provider, plan);
    const charge = chargeOf(DISCOUNTED, 3);
    const codes: number[] = [];
    provider.onUpdate = async () => {
      codes.push(await pay(subscriber, plan, charge));
    };

    // Act
    const outcome = await acceptDiscount(subscriber.userId);

    // Assert
    expect([outcome, codes]).toEqual(["accepted", [0]]);
    expect(await readDiscount(subscriber.userId)).toMatchObject({
      status: "active",
      usedCharges: 1,
    });
  });

  it.each(["ok", "timeout"] as const)(
    "stops the recurrent again when it was cancelled during an update (%s)",
    async (mode) => {
      // Arrange
      const { userId, externalId, row } = await arrangeSubscriber(
        provider,
        plan
      );
      provider.updateMode = mode;
      provider.onUpdate = () => cancelLocally(row.id);

      // Act
      const outcome = await acceptDiscount(userId);

      // Assert
      expect(outcome).toBe("unknown");
      expect((await readDiscount(userId)).status).toBe("pending");
      expect(provider.cancelled).toEqual([externalId]);
      expect(provider.recurrents.get(externalId)?.Status).toBe("Cancelled");
    }
  );

  it.each([
    ["a cancelled subscription", { cancelAtPeriodEnd: true }],
    ["a period that is over", { currentPeriodEnd: new Date(0) }],
    ["a past_due subscription", { status: "past_due" as const }],
    ["a row with no recurrent", { externalSubscriptionId: null }],
  ])("is not for %s", async (_case, values) => {
    // Arrange
    const { userId, externalId, row } = await arrangeSubscriber(provider, plan);
    await db
      .update(userSubscription)
      .set(values)
      .where(eq(userSubscription.id, row.id));

    // Act
    const outcome = await acceptDiscount(userId);

    // Assert
    expect(outcome).toBe("not_eligible");
    expect(await getDiscountOffer(userId)).toBeNull();
    expect(amountAt(externalId)).toBe(FULL);
  });

  it("is not for a deleted account", async () => {
    // Arrange
    const { userId } = await arrangeSubscriber(provider, plan);
    await db
      .update(user)
      .set({ deletedAt: new Date() })
      .where(eq(user.id, userId));

    // Act & Assert
    expect(await acceptDiscount(userId)).toBe("not_eligible");
  });

  it("is given to an account once", async () => {
    // Arrange
    const { userId } = await arrangeSubscriber(provider, plan);
    await acceptDiscount(userId);
    await db
      .update(subscriptionDiscount)
      .set({ status: "finished" })
      .where(eq(subscriptionDiscount.userId, userId));

    // Act & Assert
    expect(await acceptDiscount(userId)).toBe("not_eligible");
    expect(await getDiscountOffer(userId)).toBeNull();
  });
});
