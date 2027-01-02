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

import { GET, POST } from "@/app/api/v1/[[...rest]]/route";
import type { SubscriptionDto } from "@/server/api/v1/_schemas/billing";
import { db } from "@/server/db/connection";
import {
  subscriptionDiscount,
  subscriptionPrice,
  userSubscription,
} from "@/server/db/schema";
import { isRetentionDiscountEnabled } from "@/server/flags";
import { issueTokenPair } from "@/server/modules/auth/sessions";
import {
  arrangeSubscriber,
  DISCOUNTED,
  DISCOUNTED_MINOR,
  type FakeProvider,
  FULL,
  FULL_MINOR,
  readDiscount,
  startProvider,
} from "@/server/modules/subscription/discount/__integration__/discount-scenarios";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
} from "@/tests/integration/helpers";
import {
  type SeededPlan,
  seedPricedPlan,
} from "@/tests/integration/subscription-scenarios";

const URL_BASE = "http://localhost/api/v1/me/subscription";

let plan: SeededPlan;
let provider: FakeProvider;

const signIn = async (userId: string): Promise<Record<string, string>> => {
  const tokens = await issueTokenPair({
    userId,
    tokenVersion: 0,
    client: { platform: "ios" },
    ip: null,
  });

  return { authorization: `Bearer ${tokens?.accessToken}` };
};

const arrange = async () => {
  const subscriber = await arrangeSubscriber(provider, plan);

  return { ...subscriber, headers: await signIn(subscriber.userId) };
};

const readSubscription = async (
  headers: Record<string, string>
): Promise<SubscriptionDto> => {
  const response = await GET(new Request(URL_BASE, { headers }));

  return ((await response.json()) as { subscription: SubscriptionDto })
    .subscription;
};

const take = async (headers: Record<string, string>) => {
  const response = await POST(
    new Request(`${URL_BASE}/discount`, { method: "POST", headers })
  );

  return {
    status: response.status,
    body: (await response.json()) as {
      outcome: string;
      subscription: SubscriptionDto;
    },
  };
};

const rub = (amountMinor: number) => ({ amountMinor, currencyCode: "RUB" });

describe("the retention discount of /me/subscription", () => {
  beforeEach(async () => {
    await db.delete(subscriptionPrice);
    await resetMoneyTables();
    await seedCurrency();
    plan = await seedPricedPlan();
    provider = startProvider();
    // The flag service is outside the process.
    vi.spyOn(isRetentionDiscountEnabled, "run").mockResolvedValue(true);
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

  it("offers the discount with its dates to a user who has the right", async () => {
    const { headers, row } = await arrange();

    const subscription = await readSubscription(headers);

    expect(subscription.discount).toBeNull();
    expect(subscription.discountOffer).toMatchObject({
      price: rub(DISCOUNTED_MINOR),
      fullPrice: rub(FULL_MINOR),
      totalCharges: 3,
    });
    expect(subscription.discountOffer?.chargeDates).toHaveLength(3);
    expect(subscription.discountOffer?.chargeDates[0]).toBe(
      row.nextBillingDate?.toISOString()
    );
  });

  it("neither offers nor accepts with the flag off", async () => {
    vi.mocked(isRetentionDiscountEnabled.run).mockResolvedValue(false);
    const { headers, userId, externalId } = await arrange();

    const subscription = await readSubscription(headers);
    const { status, body } = await take(headers);

    expect(subscription.discountOffer).toBeNull();
    expect([status, body.outcome]).toEqual([200, "not_eligible"]);
    expect(await readDiscount(userId)).toBeUndefined();
    expect(provider.recurrents.get(externalId)?.Amount).toBe(FULL);
  });

  it("answers not_eligible to a user without the right", async () => {
    const { headers, row } = await arrange();
    await db
      .update(userSubscription)
      .set({ cancelAtPeriodEnd: true })
      .where(eq(userSubscription.id, row.id));

    const { status, body } = await take(headers);

    expect([status, body.outcome]).toEqual([200, "not_eligible"]);
    expect(body.subscription.discountOffer).toBeNull();
    expect(provider.updates).toHaveLength(0);
  });

  it("switches the discount on, and says so again on a repeat", async () => {
    const { headers, externalId } = await arrange();

    const first = await take(headers);
    vi.mocked(isRetentionDiscountEnabled.run).mockResolvedValue(false);
    const second = await take(headers);

    expect(first.body.outcome).toBe("accepted");
    expect(second.body.outcome).toBe("already_accepted");
    expect(provider.recurrents.get(externalId)?.Amount).toBe(DISCOUNTED);
    expect(second.body.subscription).toMatchObject({
      price: rub(FULL_MINOR),
      nextPayment: { amount: rub(DISCOUNTED_MINOR) },
      discount: { status: "active", chargesLeft: 3, totalCharges: 3 },
      discountOffer: null,
    });
  });

  it("shows an unanswered attempt as pending, and finishes it on a repeat with the flag off", async () => {
    const { headers } = await arrange();
    provider.updateMode = "lost";

    const first = await take(headers);
    vi.mocked(isRetentionDiscountEnabled.run).mockResolvedValue(false);
    provider.updateMode = "ok";
    const second = await take(headers);

    expect([first.status, first.body.outcome]).toEqual([200, "unknown"]);
    expect(first.body.subscription).toMatchObject({
      nextPayment: { amount: null },
      discount: { status: "pending", chargesLeft: 3 },
    });
    expect(second.body.outcome).toBe("accepted");
  });

  it.each([
    [1, 2],
    [2, 1],
  ])(
    "counts the dates of a cancelled subscription from the period end (%i used)",
    async (usedCharges, chargesLeft) => {
      const { headers, userId, row } = await arrange();
      await take(headers);
      await db
        .update(subscriptionDiscount)
        .set({ usedCharges })
        .where(eq(subscriptionDiscount.userId, userId));
      // Summer months: no clock change of a local run between them.
      const periodEnd = new Date("2031-06-15T09:30:00.000Z");
      await db
        .update(userSubscription)
        .set({
          cancelAtPeriodEnd: true,
          currentPeriodEnd: periodEnd,
          // Not the period end, so the two cannot be mistaken for each other.
          nextBillingDate: new Date("2031-04-01T09:30:00.000Z"),
        })
        .where(eq(userSubscription.id, row.id));

      const { discount, nextPayment } = await readSubscription(headers);
      const dates = ["2031-06-15T09:30:00.000Z", "2031-07-15T09:30:00.000Z"];

      expect(nextPayment).toBeNull();
      expect(discount?.chargesLeft).toBe(chargesLeft);
      expect(discount?.chargeDates).toEqual(dates.slice(0, chargesLeft));
      expect(discount?.fullPriceDate).toBe(
        chargesLeft === 2
          ? "2031-08-15T09:30:00.000Z"
          : "2031-07-15T09:30:00.000Z"
      );
    }
  );

  it("shows nothing once no discounted charge is left", async () => {
    const { headers, userId } = await arrange();
    await take(headers);
    await db
      .update(subscriptionDiscount)
      .set({ usedCharges: 3, status: "restoring" })
      .where(eq(subscriptionDiscount.userId, userId));

    const subscription = await readSubscription(headers);

    expect(subscription).toMatchObject({
      nextPayment: { amount: rub(FULL_MINOR) },
      discount: null,
      discountOffer: null,
    });
  });

  it("refuses a caller who is not signed in", async () => {
    const { status } = await take({ authorization: "Bearer not-a-token" });

    expect(status).toBe(401);
  });
});
