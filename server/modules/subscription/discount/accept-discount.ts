import { and, eq } from "drizzle-orm";
import { db } from "@/server/db/connection";
import {
  type SubscriptionDiscount,
  subscriptionDiscount,
} from "@/server/db/schema";
import { getActiveStatusSubscription } from "@/server/modules/billing/subscriptions";
import { lockSubscriptionOfUser } from "@/server/modules/subscription/queries/lock-subscription-of-user";

import { changeRecurrentAmount } from "./change-recurrent-amount";
import { DISCOUNT_TOTAL_CHARGES } from "./discount-rules";
import { findDiscountOfUser } from "./find-discount";
import { readDiscountTerms } from "./read-discount-terms";

export type AcceptDiscountOutcome =
  /** The recurrent charges the lower price. */
  | "accepted"
  | "already_accepted"
  | "not_eligible"
  /** The provider said no; the discount can be asked for again. */
  | "declined"
  /** No answer: the discount stays `pending` until somebody learns more. */
  | "unknown";

type Attempt = {
  discount: SubscriptionDiscount;
  externalSubscriptionId: string;
  /** Whether this call made the row. */
  isInserted: boolean;
};

/**
 * Check the right and write the intention down, under the user's lock. Every
 * attempt moves `updatedAt`, so a later step can tell it was the last one.
 */
const claimDiscount = async (
  userId: string,
  now: Date
): Promise<Attempt | "already_accepted" | "not_eligible"> =>
  await db.transaction(async (tx) => {
    await lockSubscriptionOfUser({ userId }, tx);

    const existing = await findDiscountOfUser(userId, tx);
    if (existing?.status === "active") {
      const live = await getActiveStatusSubscription(userId, tx);
      return live?.id === existing.userSubscriptionId
        ? "already_accepted"
        : "not_eligible";
    }
    if (existing && existing.status !== "pending") {
      return "not_eligible";
    }

    const terms = await readDiscountTerms(userId, now, tx);
    if (!terms || (existing && existing.userSubscriptionId !== terms.row.id)) {
      return "not_eligible";
    }

    const { externalSubscriptionId } = terms.row;

    if (existing) {
      // Strictly later than the attempt before, even within one millisecond.
      const updatedAt = new Date(
        Math.max(now.getTime(), existing.updatedAt.getTime() + 1)
      );
      const [bumped] = await tx
        .update(subscriptionDiscount)
        .set({ updatedAt })
        .where(eq(subscriptionDiscount.id, existing.id))
        .returning();

      return { discount: bumped, externalSubscriptionId, isInserted: false };
    }

    const [discount] = await tx
      .insert(subscriptionDiscount)
      .values({
        userId,
        userSubscriptionId: terms.row.id,
        discountedPriceMinor: terms.discountedPriceMinor,
        totalCharges: DISCOUNT_TOTAL_CHARGES,
        status: "pending",
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return { discount, externalSubscriptionId, isInserted: true };
  });

/** The update went through: `pending` becomes `active`, or say what is there. */
const activate = async (
  discount: SubscriptionDiscount
): Promise<AcceptDiscountOutcome> => {
  const activated = await db
    .update(subscriptionDiscount)
    .set({ status: "active", updatedAt: new Date() })
    .where(
      and(
        eq(subscriptionDiscount.id, discount.id),
        eq(subscriptionDiscount.status, "pending")
      )
    )
    .returning({ id: subscriptionDiscount.id });

  if (activated.length > 0) {
    return "accepted";
  }

  const current = await findDiscountOfUser(discount.userId);
  switch (current?.status) {
    case "active":
    case "restoring":
      return "accepted";
    case "pending":
      return "unknown";
    default:
      return current ? "not_eligible" : "declined";
  }
};

/**
 * Take back a refused attempt, only when this call made the row and nobody
 * tried since: an earlier attempt that got no answer may have been applied.
 */
const withdraw = async ({
  discount,
  isInserted,
}: Attempt): Promise<AcceptDiscountOutcome> => {
  if (!isInserted) {
    return "unknown";
  }

  const deleted = await db
    .delete(subscriptionDiscount)
    .where(
      and(
        eq(subscriptionDiscount.id, discount.id),
        eq(subscriptionDiscount.status, "pending"),
        eq(subscriptionDiscount.updatedAt, discount.updatedAt)
      )
    )
    .returning({ id: subscriptionDiscount.id });

  return deleted.length > 0 ? "declined" : "unknown";
};

/**
 * The user takes the discount instead of cancelling. Safe to repeat while the
 * outcome is unknown.
 */
export const acceptDiscount = async (
  userId: string,
  now: Date = new Date()
): Promise<AcceptDiscountOutcome> => {
  const attempt = await claimDiscount(userId, now);
  if (typeof attempt === "string") {
    return attempt;
  }

  const result = await changeRecurrentAmount({
    userId,
    userSubscriptionId: attempt.discount.userSubscriptionId,
    externalSubscriptionId: attempt.externalSubscriptionId,
    amountMinor: attempt.discount.discountedPriceMinor,
  });

  if (result === "applied") {
    return await activate(attempt.discount);
  }

  return result === "refused" ? await withdraw(attempt) : "unknown";
};
