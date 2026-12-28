import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/server/db/connection";
import { balance, currency, referral, user } from "@/server/db/schema";
import { reconcilePaymentReferral } from "@/server/modules/referrals/reconcile-payment-referral";
import { reconcileReferral } from "@/server/modules/referrals/reconcile-referral";
import { recordReferral } from "@/server/modules/referrals/record-referral";
import { settleDueReferrals } from "@/server/modules/referrals/settle-due-referrals";
import {
  closeDatabaseConnection,
  readBalance,
  resetMoneyTables,
  seedCurrency,
  seedUserWithBalance,
} from "@/tests/integration/helpers";

import {
  BONUS_MINOR,
  inDays,
  readBonusRows,
  readReferral,
  refund,
  seedFriend,
  seedPaid,
  seedReferrer,
  stubEmails,
} from "./referral-scenarios";

const CODE_PATTERN = /^[0-9a-f]{10}$/;

let emails: string[] = [];

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetMoneyTables();
  await seedCurrency();
  emails = stubEmails();
});

afterAll(async () => {
  await closeDatabaseConnection();
});

describe("recording a referral", () => {
  it("gives every account its own code", async () => {
    const first = await seedReferrer();
    const second = await seedReferrer();

    expect(first.code).toMatch(CODE_PATTERN);
    expect(second.code).not.toBe(first.code);
  });

  it("writes no row for an unknown code or an unverified owner", async () => {
    const referrer = await seedReferrer();
    await db
      .update(user)
      .set({ emailVerified: false })
      .where(eq(user.id, referrer.id));
    const unverified = await seedFriend(referrer.code);
    const unknown = await seedFriend("ffffffffff");

    expect(await readReferral(unverified.id)).toBeUndefined();
    expect(await readReferral(unknown.id)).toBeUndefined();
  });

  it("writes no row when the owner's balance is not in rubles", async () => {
    const referrer = await seedReferrer();
    await seedCurrency("KZT");
    await db
      .update(balance)
      .set({ currencyCode: "KZT" })
      .where(eq(balance.userId, referrer.id));
    const friend = await seedFriend(referrer.code);

    expect(await readReferral(friend.id)).toBeUndefined();
    await db.delete(balance).where(eq(balance.userId, referrer.id));
    await db.delete(currency).where(eq(currency.code, "KZT"));
  });

  it("keeps the first code", async () => {
    const first = await seedReferrer();
    const second = await seedReferrer();
    const friend = await seedFriend(first.code);

    await recordReferral({
      friendUserId: friend.id,
      referralCode: second.code,
    });

    expect((await readReferral(friend.id)).referrerUserId).toBe(first.id);
  });

  it("pays nobody for a friend on the inviter's device", async () => {
    const referrer = await seedReferrer();
    const deviceId = "22222222-2222-4222-8222-222222222222";
    await db
      .update(user)
      .set({ signupDeviceId: deviceId })
      .where(eq(user.id, referrer.id));
    const friendId = await seedUserWithBalance();
    await db
      .update(user)
      .set({ signupDeviceId: deviceId })
      .where(eq(user.id, friendId));
    await recordReferral({
      friendUserId: friendId,
      referralCode: referrer.code,
    });
    await seedPaid(friendId);

    await settleDueReferrals(inDays(8));
    await reconcileReferral((await readReferral(friendId)).id, inDays(8));

    expect((await readReferral(friendId)).blockedReason).toBe("device");
    expect((await readBalance(friendId)).topupAmount).toBe(0);
    expect((await readBalance(referrer.id)).topupAmount).toBe(0);
  });
});

describe("paying a referral", () => {
  it("credits the friend once under concurrent reconciles", async () => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code);
    await seedPaid(friend.id);

    await Promise.all(
      Array.from({ length: 5 }, () => reconcileReferral(friend.referralId))
    );

    expect((await readBalance(friend.id)).topupAmount).toBe(BONUS_MINOR);
    expect(
      await readBonusRows(friend.id, "referral_friend_bonus")
    ).toHaveLength(1);
    expect((await readBalance(referrer.id)).topupAmount).toBe(0);
  });

  it("pays the inviter once, after seven days, with one notice", async () => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code);
    await seedPaid(friend.id);
    await reconcileReferral(friend.referralId, inDays(6));

    const notices = await Promise.all(
      Array.from({ length: 5 }, () =>
        reconcileReferral(friend.referralId, inDays(8))
      )
    );

    expect((await readBalance(referrer.id)).topupAmount).toBe(BONUS_MINOR);
    expect(await readBonusRows(referrer.id, "referral_bonus")).toHaveLength(1);
    expect((await readReferral(friend.id)).referrerOutcome).toBe("paid");
    expect(notices.filter(Boolean)).toEqual([
      { referrerUserId: referrer.id, bonusMinor: BONUS_MINOR },
    ]);
  });

  it("takes the payment credited first, not the one opened first", async () => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code);
    // Opened first, credited last.
    await seedPaid(friend.id, {
      createdAt: inDays(-5),
      paidAt: inDays(-1),
    });
    const creditedFirst = await seedPaid(friend.id, {
      amount: 200_000,
      createdAt: inDays(-4),
      paidAt: inDays(-3),
    });

    await reconcileReferral(friend.referralId, inDays(8));

    expect((await readReferral(friend.id)).paymentIntentId).toBe(
      creditedFirst.id
    );
    expect((await readBalance(friend.id)).topupAmount).toBe(30_000);
    expect((await readBalance(referrer.id)).topupAmount).toBe(30_000);
  });

  it("ignores a second payment", async () => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code);
    const first = await seedPaid(friend.id, { paidAt: inDays(-1) });
    await reconcileReferral(friend.referralId);
    await seedPaid(friend.id, { amount: 500_000 });

    await reconcileReferral(friend.referralId);
    await settleDueReferrals(inDays(8));

    expect((await readReferral(friend.id)).paymentIntentId).toBe(first.id);
    expect((await readBalance(friend.id)).topupAmount).toBe(BONUS_MINOR);
    expect((await readBalance(referrer.id)).topupAmount).toBe(BONUS_MINOR);
  });

  it("takes the first credited payment that qualifies", async () => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code);
    await seedPaid(friend.id, { paidAt: inDays(-3), isNotCredited: true });
    await seedPaid(friend.id, { paidAt: inDays(-2), amount: 100 });
    const qualifying = await seedPaid(friend.id, { paidAt: inDays(-1) });

    await reconcileReferral(friend.referralId);

    expect((await readReferral(friend.id)).paymentIntentId).toBe(qualifying.id);
  });
});

describe("refunds", () => {
  const arrange = async (
    friendTopup = 0
  ): Promise<{
    referrerId: string;
    friendId: string;
    referralId: string;
    intent: Awaited<ReturnType<typeof seedPaid>>;
  }> => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code, friendTopup);
    const intent = await seedPaid(friend.id);
    await reconcileReferral(friend.referralId);

    return {
      referrerId: referrer.id,
      friendId: friend.id,
      referralId: friend.referralId,
      intent,
    };
  };

  it("credits nothing for a payment refunded before it was first seen", async () => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code, 100_000);
    const intent = await seedPaid(friend.id);
    await refund(intent, 99_900);

    await reconcileReferral(friend.referralId);
    await reconcileReferral(friend.referralId, inDays(8));

    const row = await readReferral(friend.id);
    expect(row.friendBonusMinor).toBe(0);
    expect(row.referrerOutcome).toBe("refunded");
    expect((await readBalance(friend.id)).topupAmount).toBe(100_000 - 99_900);
    expect(
      await readBonusRows(friend.id, "referral_friend_bonus")
    ).toHaveLength(0);
    expect(await readBonusRows(referrer.id, "referral_bonus")).toHaveLength(0);
  });

  it.each([
    { isSeenBefore: true, friendRows: [BONUS_MINOR, -6000] },
    { isSeenBefore: false, friendRows: [9000] },
  ])(
    "settles a refund once beside a pay and the cron (seen before: $isSeenBefore)",
    async ({ isSeenBefore, friendRows }) => {
      const referrer = await seedReferrer();
      const friend = await seedFriend(referrer.code, 100_000);
      const intent = await seedPaid(friend.id);
      if (isSeenBefore) {
        await reconcileReferral(friend.referralId);
      }
      await refund(intent, 39_900);

      await Promise.all([
        // The refund notification and a repeated `pay`.
        reconcilePaymentReferral({
          accountId: null,
          paymentTransactionId: intent.externalTransactionId,
        }),
        reconcilePaymentReferral({
          accountId: friend.id,
          paymentTransactionId: intent.externalTransactionId,
        }),
        settleDueReferrals(inDays(8)),
      ]);
      // The cron may have looked before the row had a due date.
      await settleDueReferrals(inDays(8));

      const rows = await readBonusRows(friend.id, "referral_friend_bonus");
      expect(rows.map((row) => row.amount)).toEqual(friendRows);
      expect((await readBalance(friend.id)).topupAmount).toBe(
        100_000 - 39_900 + 9000
      );
      expect(await readBonusRows(referrer.id, "referral_bonus")).toHaveLength(
        1
      );
      expect((await readBalance(referrer.id)).topupAmount).toBe(9000);
    }
  );

  it("lowers both bonuses after a partial refund before the hold ends", async () => {
    const { referrerId, friendId, referralId, intent } = await arrange(100_000);
    await refund(intent, 39_900);

    await reconcileReferral(referralId);
    await reconcileReferral(referralId, inDays(8));

    // 600 RUB left: 90 RUB each.
    expect((await readBalance(friendId)).topupAmount).toBe(
      100_000 + BONUS_MINOR - 39_900 - 6000
    );
    expect((await readBalance(referrerId)).topupAmount).toBe(9000);
    const rows = await readBonusRows(friendId, "referral_friend_bonus");
    expect(rows.map((row) => row.amount)).toEqual([BONUS_MINOR, -6000]);
  });

  it("pays the inviter nothing when less than the minimum is left", async () => {
    const { referrerId, friendId, referralId, intent } = await arrange(100_000);
    await refund(intent, 99_900);

    await reconcileReferral(referralId, inDays(8));
    await reconcileReferral(referralId, inDays(9));

    expect((await readReferral(friendId)).referrerOutcome).toBe("refunded");
    expect((await readReferral(friendId)).friendBonusMinor).toBe(0);
    expect((await readBalance(friendId)).topupAmount).toBe(100_000 - 99_900);
    expect((await readBalance(referrerId)).topupAmount).toBe(0);
    expect(emails).toHaveLength(0);
  });

  it("takes only the friend's bonus back after the inviter was paid", async () => {
    const { referrerId, friendId, referralId, intent } = await arrange(100_000);
    await reconcileReferral(referralId, inDays(8));
    await refund(intent, 99_900);

    await settleDueReferrals(inDays(9));
    await settleDueReferrals(inDays(9));

    expect((await readBalance(referrerId)).topupAmount).toBe(BONUS_MINOR);
    expect((await readBalance(friendId)).topupAmount).toBe(100_000 - 99_900);
    expect(await readBonusRows(friendId, "referral_friend_bonus")).toHaveLength(
      2
    );
  });

  it("floors the take-back at zero", async () => {
    const { friendId, referralId, intent } = await arrange();
    await db
      .update(balance)
      .set({ topupAmount: 99_900 + 4000 })
      .where(eq(balance.userId, friendId));
    await refund(intent, 99_900);

    await reconcileReferral(referralId);

    expect((await readBalance(friendId)).topupAmount).toBe(0);
    const rows = await readBonusRows(friendId, "referral_friend_bonus");
    expect(rows.at(-1)?.amount).toBe(-4000);
  });

  it("leaves a pool in debt alone and does not try again", async () => {
    const { friendId, referralId, intent } = await arrange();
    await db
      .update(balance)
      .set({ topupAmount: -5000 })
      .where(eq(balance.userId, friendId));
    await refund(intent, 99_900);

    await reconcileReferral(referralId);
    await db
      .update(balance)
      .set({ topupAmount: 70_000 })
      .where(eq(balance.userId, friendId));
    await reconcileReferral(referralId);

    expect((await readBalance(friendId)).topupAmount).toBe(70_000);
    expect((await readReferral(friendId)).friendBonusMinor).toBe(0);
    expect(await readBonusRows(friendId, "referral_friend_bonus")).toHaveLength(
      1
    );
  });
});

describe("the monthly limit", () => {
  const seedPaidReferrals = async (
    referrerId: string,
    count: number,
    paidAt: Date
  ): Promise<void> => {
    for (let index = 0; index < count; index += 1) {
      await db.insert(referral).values({
        friendUserId: await seedUserWithBalance(),
        referrerUserId: referrerId,
        paidAt,
        referrerOutcome: "paid",
        referrerSettledAt: paidAt,
      });
    }
  };

  const seedDueFriend = async (code: string, paidAt: Date): Promise<string> => {
    const friend = await seedFriend(code);
    await seedPaid(friend.id, { paidAt });
    return friend.referralId;
  };

  const readOutcomes = async (ids: string[]): Promise<(string | null)[]> => {
    const rows = await db.select().from(referral);
    return rows
      .filter((row) => ids.includes(row.id))
      .map((row) => row.referrerOutcome)
      .sort();
  };

  it("lets only one of two concurrent payouts take the last place", async () => {
    const referrer = await seedReferrer();
    const paidAt = new Date("2030-03-10T12:00:00Z");
    await seedPaidReferrals(referrer.id, 19, paidAt);
    const ids = [
      await seedDueFriend(referrer.code, paidAt),
      await seedDueFriend(referrer.code, paidAt),
    ];
    const now = new Date("2030-03-20T12:00:00Z");

    await Promise.all(ids.map((id) => reconcileReferral(id, now)));

    expect(await readOutcomes(ids)).toEqual(["limit", "paid"]);
    expect((await readBalance(referrer.id)).topupAmount).toBe(BONUS_MINOR);
  });

  it("counts months by Moscow time", async () => {
    const referrer = await seedReferrer();
    // 31 March 21:00 UTC is 1 April 00:00 in Moscow.
    await seedPaidReferrals(referrer.id, 20, new Date("2030-03-31T20:59:59Z"));
    const march = await seedDueFriend(
      referrer.code,
      new Date("2030-03-31T20:00:00Z")
    );
    const april = await seedDueFriend(
      referrer.code,
      new Date("2030-03-31T21:00:00Z")
    );
    const now = new Date("2030-04-20T12:00:00Z");

    await reconcileReferral(march, now);
    await reconcileReferral(april, now);

    expect(await readOutcomes([march])).toEqual(["limit"]);
    expect(await readOutcomes([april])).toEqual(["paid"]);
  });
});

describe("the cron pass", () => {
  it("recovers a missed payment and pays each side once over two runs", async () => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code);
    await seedPaid(friend.id, { paidAt: inDays(-8) });

    const first = await settleDueReferrals();
    const second = await settleDueReferrals();

    expect(first).toMatchObject({ processedCount: 1, failedCount: 0 });
    expect(second).toMatchObject({ processedCount: 0, failedCount: 0 });
    expect((await readBalance(friend.id)).topupAmount).toBe(BONUS_MINOR);
    expect((await readBalance(referrer.id)).topupAmount).toBe(BONUS_MINOR);
    expect(emails).toHaveLength(1);
  });

  it("settles a deleted inviter as unavailable", async () => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code);
    await seedPaid(friend.id);
    await reconcileReferral(friend.referralId);
    await db.delete(user).where(eq(user.id, referrer.id));

    await settleDueReferrals(inDays(8));

    const row = await readReferral(friend.id);
    expect(row.referrerUserId).toBeNull();
    expect(row.referrerOutcome).toBe("unavailable");
  });

  it("counts a failed referral and goes on to the next", async () => {
    const referrer = await seedReferrer();
    const broken = await seedFriend(referrer.code);
    const healthy = await seedFriend(referrer.code);
    await seedPaid(broken.id);
    await seedPaid(healthy.id);
    await db.execute(
      sql.raw(`
        CREATE OR REPLACE FUNCTION referral_test_failure() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'injected failure'; END $$ LANGUAGE plpgsql
      `)
    );
    await db.execute(
      sql.raw(`
        CREATE TRIGGER referral_test_failure BEFORE UPDATE ON "Referral"
        FOR EACH ROW WHEN (NEW.id = '${broken.referralId}')
        EXECUTE FUNCTION referral_test_failure()
      `)
    );
    vi.spyOn(console, "error").mockReturnValue(undefined);

    const result = await settleDueReferrals().finally(() =>
      db.execute(
        sql.raw("DROP FUNCTION IF EXISTS referral_test_failure() CASCADE")
      )
    );

    expect(result).toMatchObject({ processedCount: 2, failedCount: 1 });
    // The failed one left nothing behind.
    expect((await readBalance(broken.id)).topupAmount).toBe(0);
    expect((await readBalance(healthy.id)).topupAmount).toBe(BONUS_MINOR);
  });
});
