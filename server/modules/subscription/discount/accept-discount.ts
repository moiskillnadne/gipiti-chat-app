import { eq } from "drizzle-orm";
import {
  type SubscriptionDiscount,
  subscriptionDiscount,
} from "@/server/db/schema";
import { getActiveStatusSubscription } from "@/server/modules/billing/subscriptions";

import { changeRecurrentAmount } from "./change-recurrent-amount";
import { DISCOUNT_TOTAL_CHARGES } from "./discount-rules";
import { findDiscountOfUser } from "./find-discount";
import { readDiscountTerms } from "./read-discount-terms";
import { underUserLock } from "./under-user-lock";
import {
  activatePendingDiscount,
  deletePendingDiscount,
} from "./write-discount";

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
  await underUserLock(userId, async (tx) => {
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
  if (await activatePendingDiscount(discount.userId, discount.id)) {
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
 * Take an attempt back, only when this call made the row and nobody tried
 * since: an earlier attempt that got no answer may have been applied.
 */
const withdraw = async <Answer extends AcceptDiscountOutcome>(
  { discount, isInserted }: Attempt,
  answer: Answer
): Promise<Answer | "unknown"> => {
  if (!isInserted) {
    return "unknown";
  }

  const isDeleted = await deletePendingDiscount(discount);

  return isDeleted ? answer : "unknown";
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

  switch (result) {
    case "applied":
      return await activate(attempt.discount);
    case "refused":
      return await withdraw(attempt, "declined");
    // Nothing was sent, so nothing can have changed.
    case "not_live":
      return await withdraw(attempt, "not_eligible");
    default:
      return "unknown";
  }
};
