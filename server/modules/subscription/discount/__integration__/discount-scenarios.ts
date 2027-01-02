/**
 * A CloudPayments that remembers its recurrents, and the arrangements shared
 * by the discount's integration tests.
 */
import { eq } from "drizzle-orm";
import { vi } from "vitest";

import { db } from "@/server/db/connection";
import {
  subscriptionDiscount,
  type UserSubscription,
} from "@/server/db/schema";
import { seedUserWithBalance } from "@/tests/integration/helpers";
import {
  deliver,
  payPayload,
  recurrentPayload,
  type SeededPlan,
  seedSubscriptionRow,
} from "@/tests/integration/subscription-scenarios";

export const FULL_MINOR = 99_900;
export const DISCOUNTED_MINOR = 69_900;
export const FULL = FULL_MINOR / 100;
export const DISCOUNTED = DISCOUNTED_MINOR / 100;

const HOUR_MS = 60 * 60 * 1000;

export type Recurrent = {
  Id: string;
  AccountId: string;
  Amount: number;
  Status: string;
  Currency: string;
  StartDateIso: string;
  SuccessfulTransactionsNumber: number;
  LastTransactionDateIso: string | null;
};

/**
 * What the next `update` does: `timeout` applies it and loses the answer,
 * `lost` loses the request itself.
 */
export type UpdateMode = "ok" | "refuse" | "timeout" | "lost";

export type FakeProvider = {
  recurrents: Map<string, Recurrent>;
  updates: Record<string, unknown>[];
  cancelled: string[];
  updateMode: UpdateMode;
  /** Runs while an `update` is on its way. */
  onUpdate?: () => Promise<unknown>;
  /** Runs while a `create` is on its way. */
  onCreate?: () => Promise<unknown>;
  /** Runs once a `cancel` is applied, before it answers. */
  onCancel?: () => Promise<unknown>;
  /** Runs once a `get` has read the recurrent, before it answers. */
  onGet?: () => Promise<unknown>;
  creates: Record<string, unknown>[];
  /** Ids read with `get`. */
  reads: string[];
  /** These recurrents (or accounts, for `find`) do not answer. */
  silent: Set<string>;
  /** `lost` makes the recurrent and loses the answer. */
  createMode: "ok" | "lost";
};

const answer = (Model: unknown, Success = true): Response =>
  Response.json({ Success, Model, Message: Success ? null : "refused" });

export const startProvider = (): FakeProvider => {
  const provider: FakeProvider = {
    recurrents: new Map(),
    updates: [],
    cancelled: [],
    updateMode: "ok",
    creates: [],
    reads: [],
    silent: new Set(),
    createMode: "ok",
  };

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body));
    if (provider.silent.has(body.Id ?? body.accountId)) {
      throw new Error("provider timeout");
    }
    if (url.endsWith("/subscriptions/find")) {
      return answer(
        [...provider.recurrents.values()].filter(
          ({ AccountId }) => AccountId === body.accountId
        )
      );
    }
    if (url.endsWith("/subscriptions/create")) {
      provider.creates.push(body);
      await provider.onCreate?.();
      const created = makeRecurrent({
        Id: `sc_new_${provider.creates.length}_${body.AccountId}`,
        AccountId: body.AccountId,
        Amount: body.Amount,
        StartDateIso: body.StartDate,
      });
      provider.recurrents.set(created.Id, created);
      if (provider.createMode === "lost") {
        throw new Error("provider timeout");
      }
      return answer({ ...created });
    }

    const recurrent = provider.recurrents.get(body.Id);
    if (!recurrent) {
      return answer(null, false);
    }

    if (url.endsWith("/subscriptions/get")) {
      provider.reads.push(recurrent.Id);
      const snapshot = { ...recurrent };
      await provider.onGet?.();
      return answer(snapshot);
    }
    if (url.endsWith("/subscriptions/cancel")) {
      provider.cancelled.push(recurrent.Id);
      recurrent.Status = "Cancelled";
      await provider.onCancel?.();
      return answer(null);
    }
    if (url.endsWith("/subscriptions/update")) {
      await provider.onUpdate?.();
      if (provider.updateMode === "refuse") {
        return answer(null, false);
      }
      if (provider.updateMode === "lost") {
        throw new Error("provider timeout");
      }
      provider.updates.push(body);
      // As the real one: any update brings a recurrent back to life.
      recurrent.Amount = body.Amount;
      recurrent.Status = "Active";
      if (provider.updateMode === "timeout") {
        throw new Error("provider timeout");
      }
      return answer({ ...recurrent });
    }

    throw new Error(`unexpected request ${url}`);
  });

  return provider;
};

export const makeRecurrent = (
  values: Pick<Recurrent, "Id" | "AccountId"> & Partial<Recurrent>
): Recurrent => ({
  Amount: FULL,
  Status: "Active",
  Currency: "RUB",
  StartDateIso: new Date().toISOString().slice(0, 19),
  SuccessfulTransactionsNumber: 0,
  LastTransactionDateIso: null,
  ...values,
});

export type Subscriber = {
  userId: string;
  externalId: string;
  row: UserSubscription;
};

export const arrangeSubscriber = async (
  provider: FakeProvider,
  plan: SeededPlan
): Promise<Subscriber> => {
  const userId = await seedUserWithBalance();
  const row = await seedSubscriptionRow({ userId, planId: plan.id });
  const externalId = row.externalSubscriptionId as string;
  provider.recurrents.set(
    externalId,
    makeRecurrent({ Id: externalId, AccountId: userId })
  );

  return { userId, externalId, row };
};

export const readDiscount = async (userId: string) => {
  const [discount] = await db
    .select()
    .from(subscriptionDiscount)
    .where(eq(subscriptionDiscount.userId, userId));

  return discount;
};

let nextTransactionId = 1000;

export type Charge = {
  amount: number;
  transactionId: number;
  chargedAt: Date;
};

/** A charge made `hoursAgo`; charges of one test are hours apart. */
export const chargeOf = (amount: number, hoursAgo: number): Charge => ({
  amount,
  transactionId: nextTransactionId++,
  chargedAt: new Date(Date.now() - hoursAgo * HOUR_MS),
});

export const pay = async (
  { userId, externalId }: Subscriber,
  plan: SeededPlan,
  { amount, transactionId, chargedAt }: Charge
): Promise<number> =>
  await deliver("pay", {
    ...payPayload({
      userId,
      plan,
      externalId,
      transactionId,
      chargedAt,
      sessionId: `ps_${externalId.slice(0, 40)}`,
    }),
    Amount: amount,
  });

/** `amount` is what the notification says, which need not be the charge. */
export const recurrent = async (
  { userId, externalId }: Subscriber,
  { amount, chargedAt }: Charge
): Promise<number> =>
  await deliver("recurrent", {
    ...recurrentPayload({ userId, externalId, chargedAt }),
    Amount: amount,
  });
