import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { loadMe } from "@/server/api/v1/me/load-me";
import { db } from "@/server/db/connection";
import { balance, type Referral, referral } from "@/server/db/schema";
import { getReferralSummary } from "@/server/modules/referrals/get-referral-summary";
import { reconcileReferral } from "@/server/modules/referrals/reconcile-referral";
import {
  closeDatabaseConnection,
  resetMoneyTables,
  seedCurrency,
  seedUserWithBalance,
} from "@/tests/integration/helpers";

import {
  BONUS_MINOR,
  DAY_MS,
  inDays,
  seedFriend,
  seedPaid,
  seedReferrer,
  stubEmails,
} from "./referral-scenarios";

type ReferralFields = Partial<typeof referral.$inferInsert>;

/** A row written straight, for the states that take long to reach. */
const seedRow = async (
  referrerUserId: string,
  fields: ReferralFields = {}
): Promise<Referral> => {
  const friendUserId = await seedUserWithBalance();
  const [row] = await db
    .insert(referral)
    .values({ friendUserId, referrerUserId, ...fields })
    .returning();

  return row;
};

const held = (): ReferralFields => ({
  paidAt: new Date(),
  friendBonusMinor: BONUS_MINOR,
  referrerDueAt: inDays(7),
});

const settled = (
  referrerOutcome: "paid" | "limit",
  referrerBonusMinor: number | null
): ReferralFields => ({
  ...held(),
  referrerSettledAt: new Date(),
  referrerOutcome,
  referrerBonusMinor,
});

const summaryOf = async (userId: string) => {
  const summary = await getReferralSummary(userId);
  if (!summary) {
    throw new Error("seeded user is missing");
  }

  return summary;
};

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetMoneyTables();
  await seedCurrency();
  stubEmails();
});

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("getReferralSummary", () => {
  it("sums every row, not only the hundred it lists", async () => {
    const referrer = await seedReferrer();
    for (let index = 0; index < 101; index++) {
      await seedRow(referrer.id, settled("paid", 100));
    }
    for (let index = 0; index < 3; index++) {
      await seedRow(referrer.id, {
        ...held(),
        // Another month than the paid rows, which used up this month's limit.
        paidAt: inDays(-62),
        createdAt: inDays(-30),
      });
    }

    const summary = await summaryOf(referrer.id);

    expect(summary.earnedMinor).toBe(10_100);
    expect(summary.pendingMinor).toBe(3 * BONUS_MINOR);
    expect(summary.friends).toHaveLength(100);
  });

  it("counts no blocked, refunded or limited row as pending", async () => {
    const referrer = await seedReferrer();
    await seedRow(referrer.id, { ...held(), blockedReason: "device" });
    await seedRow(referrer.id, { ...held(), friendBonusMinor: 0 });
    await seedRow(referrer.id, settled("limit", null));

    const summary = await summaryOf(referrer.id);

    expect(summary.pendingMinor).toBe(0);
    expect(summary.earnedMinor).toBe(0);
    expect(summary.friends.map(({ status }) => status).sort()).toEqual([
      "limit",
      "not_counted",
      "refunded",
    ]);
  });

  it("never shows another inviter's rows", async () => {
    const referrer = await seedReferrer();
    const other = await seedReferrer();
    await seedRow(other.id, settled("paid", BONUS_MINOR));
    await seedRow(other.id, held());

    const summary = await summaryOf(referrer.id);

    expect(summary).toMatchObject({
      earnedMinor: 0,
      pendingMinor: 0,
      friends: [],
    });
  });

  it("follows a friend from sign-up to the held bonus", async () => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code);
    const before = await summaryOf(referrer.id);

    await seedPaid(friend.id);
    await reconcileReferral(friend.referralId);
    const after = await summaryOf(referrer.id);

    expect(before.friends[0]?.status).toBe("registered");
    expect(after.friends[0]).toMatchObject({
      status: "awaiting_payout",
      bonusMinor: BONUS_MINOR,
    });
    expect(after.pendingMinor).toBe(BONUS_MINOR);
  });
});

describe("the monthly limit in what the inviter is promised", () => {
  /** A held row paid at `paidAt`; a later `order` is due later. */
  const heldAt = (
    paidAt: Date,
    order = 0,
    fields: ReferralFields = {}
  ): ReferralFields => ({
    paidAt,
    friendBonusMinor: BONUS_MINOR,
    referrerDueAt: new Date(paidAt.getTime() + 7 * DAY_MS + order),
    ...fields,
  });

  const paidRow = (moment: Date): ReferralFields => ({
    ...heldAt(moment),
    referrerSettledAt: new Date(),
    referrerOutcome: "paid",
    referrerBonusMinor: BONUS_MINOR,
  });

  const MID_MONTH = new Date("2026-12-15T09:00:00.000Z");

  const seedMany = async (
    referrerUserId: string,
    total: number,
    fieldsOf: (index: number) => ReferralFields
  ): Promise<string[]> => {
    const ids: string[] = [];
    for (let index = 0; index < total; index++) {
      ids.push((await seedRow(referrerUserId, fieldsOf(index))).id);
    }

    return ids;
  };

  const countByStatus = async (userId: string) => {
    const { friends, pendingMinor } = await summaryOf(userId);
    const count = (status: string): number =>
      friends.filter((friend) => friend.status === status).length;

    return {
      awaiting: count("awaiting_payout"),
      limit: count("limit"),
      pendingMinor,
    };
  };

  it("leaves the last due of 21 held in one month without a place", async () => {
    const referrer = await seedReferrer();
    // The oldest account is due last: the place goes by due date.
    await seedMany(referrer.id, 21, (index) =>
      heldAt(MID_MONTH, 21 - index, { createdAt: inDays(index - 40) })
    );

    const { friends, pendingMinor } = await summaryOf(referrer.id);

    expect(pendingMinor).toBe(20 * BONUS_MINOR);
    expect(friends.at(-1)).toMatchObject({
      status: "limit",
      bonusMinor: null,
      payoutAt: null,
    });
    expect(
      friends.filter(({ status }) => status === "awaiting_payout")
    ).toHaveLength(20);
  });

  it("gives the paid rows their places first", async () => {
    const referrer = await seedReferrer();
    await seedMany(referrer.id, 5, () => paidRow(MID_MONTH));
    await seedMany(referrer.id, 16, (index) => heldAt(MID_MONTH, index));

    expect(await countByStatus(referrer.id)).toEqual({
      awaiting: 15,
      limit: 1,
      pendingMinor: 15 * BONUS_MINOR,
    });
  });

  it("counts places taken by rows beyond the listed hundred", async () => {
    const referrer = await seedReferrer();
    await seedMany(referrer.id, 20, () => ({
      ...paidRow(MID_MONTH),
      createdAt: inDays(-90),
    }));
    await seedMany(referrer.id, 100, () => ({}));
    await seedRow(referrer.id, heldAt(MID_MONTH, 0, { createdAt: inDays(1) }));

    const { friends, pendingMinor } = await summaryOf(referrer.id);

    expect(friends).toHaveLength(100);
    expect(friends[0]?.status).toBe("limit");
    expect(pendingMinor).toBe(0);
  });

  it("starts a new month at midnight Moscow time", async () => {
    const referrer = await seedReferrer();
    const november = new Date("2026-11-10T09:00:00.000Z");
    await seedMany(referrer.id, 20, () => paidRow(november));
    await seedRow(
      referrer.id,
      heldAt(new Date("2026-11-30T20:59:59.000Z"), 0, {
        createdAt: inDays(1),
      })
    );
    await seedRow(
      referrer.id,
      heldAt(new Date("2026-11-30T21:00:00.000Z"), 0, {
        createdAt: inDays(2),
      })
    );

    const { friends, pendingMinor } = await summaryOf(referrer.id);

    expect(friends.slice(0, 2).map(({ status }) => status)).toEqual([
      "awaiting_payout",
      "limit",
    ]);
    expect(pendingMinor).toBe(BONUS_MINOR);
  });

  it("gives a refunded held row no place", async () => {
    const referrer = await seedReferrer();
    await seedMany(referrer.id, 19, () => paidRow(MID_MONTH));
    await seedRow(referrer.id, heldAt(MID_MONTH, 0, { friendBonusMinor: 0 }));
    await seedRow(referrer.id, heldAt(MID_MONTH, 1));

    expect(await countByStatus(referrer.id)).toEqual({
      awaiting: 1,
      limit: 0,
      pendingMinor: BONUS_MINOR,
    });
  });
});

describe("the first payment bonus of GET /me", () => {
  const bonusOf = async (userId: string) =>
    (await loadMe(userId))?.firstPaymentBonus;

  it("is offered to an invited account that has not paid", async () => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code);

    expect(await bonusOf(friend.id)).toMatchObject({ percent: 15 });
    expect(await bonusOf(referrer.id)).toBeNull();
  });

  it("ends with a credited payment, before any reconcile", async () => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code);
    await seedPaid(friend.id);

    expect(await bonusOf(friend.id)).toBeNull();
  });

  it("stays after a payment below the minimum or one not credited", async () => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code);
    await seedPaid(friend.id, { amount: 10_000 });
    await seedPaid(friend.id, { isNotCredited: true });

    expect(await bonusOf(friend.id)).not.toBeNull();
  });

  it("is not offered to a blocked sign-up or a balance not in rubles", async () => {
    const referrer = await seedReferrer();
    const blocked = await seedFriend(referrer.code);
    await db
      .update(referral)
      .set({ blockedReason: "device" })
      .where(eq(referral.id, blocked.referralId));
    const foreign = await seedFriend(referrer.code);
    await seedCurrency("USD");
    await db
      .update(balance)
      .set({ currencyCode: "USD" })
      .where(eq(balance.userId, foreign.id));

    expect(await bonusOf(blocked.id)).toBeNull();
    expect(await bonusOf(foreign.id)).toBeNull();
  });
});
