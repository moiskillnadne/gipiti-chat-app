import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/server/db/connection";
import { subscriptionPrice } from "@/server/db/schema";
import {
  readReferral,
  seedFriend,
  seedReferrer,
  stubEmails,
} from "@/server/modules/referrals/__integration__/referral-scenarios";
import {
  closeDatabaseConnection,
  readBalance,
  resetMoneyTables,
  seedCurrency,
  seedPaymentIntent,
} from "@/tests/integration/helpers";
import {
  deliver,
  PLAN_PRICE_MINOR,
  payPayload,
  recurrentPayload,
  seedPricedPlan,
} from "@/tests/integration/subscription-scenarios";

const TOPUP_MINOR = 50_000;

beforeEach(async () => {
  vi.restoreAllMocks();
  await resetMoneyTables();
  // A price left behind holds the currency other files delete.
  await db.delete(subscriptionPrice);
  await seedCurrency();
  stubEmails();
});

afterAll(async () => {
  await db.execute(
    sql.raw("DROP FUNCTION IF EXISTS referral_test_failure() CASCADE")
  );
  await db.delete(subscriptionPrice);
  await closeDatabaseConnection();
});

const arrangeTopup = async (): Promise<{
  friendId: string;
  payload: Record<string, unknown>;
}> => {
  const referrer = await seedReferrer();
  const friend = await seedFriend(referrer.code);
  const intent = await seedPaymentIntent({
    userId: friend.id,
    kind: "topup",
    amount: TOPUP_MINOR,
  });

  return {
    friendId: friend.id,
    payload: {
      AccountId: friend.id,
      Amount: TOPUP_MINOR / 100,
      Currency: "RUB",
      TransactionId: 5001,
      Data: JSON.stringify({ kind: "topup", sessionId: intent.sessionId }),
    },
  };
};

describe("referral bonus through the CloudPayments webhook", () => {
  it("credits the friend once for a repeated pay", async () => {
    const { friendId, payload } = await arrangeTopup();

    const codes = await Promise.all([
      deliver("pay", payload),
      deliver("pay", payload),
    ]);

    expect(codes).toEqual([0, 0]);
    expect((await readBalance(friendId)).topupAmount).toBe(TOPUP_MINOR + 7500);
  });

  it("takes the bonus back on a refund notification", async () => {
    const { friendId, payload } = await arrangeTopup();
    await deliver("pay", payload);

    await deliver("refund", {
      AccountId: friendId,
      Amount: TOPUP_MINOR / 100,
      TransactionId: 5002,
      PaymentTransactionId: 5001,
    });

    expect((await readBalance(friendId)).topupAmount).toBe(0);
    expect((await readReferral(friendId)).friendBonusMinor).toBe(0);
  });

  it("answers code 0 and keeps the payment when the bonus fails", async () => {
    const { friendId, payload } = await arrangeTopup();
    await db.execute(
      sql.raw(`
        CREATE OR REPLACE FUNCTION referral_test_failure() RETURNS trigger AS $$
        BEGIN RAISE EXCEPTION 'injected failure'; END $$ LANGUAGE plpgsql
      `)
    );
    await db.execute(
      sql.raw(`
        CREATE TRIGGER referral_test_failure BEFORE UPDATE ON "Referral"
        FOR EACH ROW EXECUTE FUNCTION referral_test_failure()
      `)
    );
    vi.spyOn(console, "error").mockReturnValue(undefined);

    const code = await deliver("pay", payload);

    expect(code).toBe(0);
    expect((await readBalance(friendId)).topupAmount).toBe(TOPUP_MINOR);
    await db.execute(
      sql.raw("DROP FUNCTION IF EXISTS referral_test_failure() CASCADE")
    );
  });

  it("pays a subscription that recurrent credited first, when pay arrives", async () => {
    const referrer = await seedReferrer();
    const friend = await seedFriend(referrer.code);
    const plan = await seedPricedPlan();
    const chargedAt = new Date();
    const externalId = "sc_referral";

    await deliver(
      "recurrent",
      recurrentPayload({ userId: friend.id, externalId, chargedAt })
    );
    await deliver(
      "pay",
      payPayload({
        userId: friend.id,
        plan,
        externalId,
        transactionId: 6001,
        chargedAt,
      })
    );

    const row = await readReferral(friend.id);
    expect(row.paymentAmountMinor).toBe(PLAN_PRICE_MINOR);
    expect(row.friendBonusMinor).toBe(15_000);
    expect((await readBalance(friend.id)).topupAmount).toBe(15_000);
  });
});
