import { eq, sql } from "drizzle-orm";

import { db } from "@/server/db/connection";
import {
  type IntegrationConnection,
  integrationConnection,
  user,
} from "@/server/db/schema";
import { causeChain } from "@/server/db/unique-violation";
import { deleteAccountContent } from "@/server/modules/account-deletion/queries/delete-account-content";
import {
  deleteSignInData,
  lockSignInsOfAccount,
} from "@/server/modules/auth/queries/delete-sign-in-data";
import {
  type ForfeitAmount,
  forfeitBalance,
} from "@/server/modules/billing/queries/forfeit-balance";
import { closeIntentsOfDeletedAccount } from "@/server/modules/payments/queries/close-intents-of-deleted-account";
import { settleReferralsOfDeletedAccount } from "@/server/modules/referrals/queries/settle-referrals-of-deleted-account";
import {
  closeSubscriptionsOfDeletedAccount,
  hasLiveRecurrent,
} from "@/server/modules/subscription/queries/close-subscriptions-of-deleted-account";
import { lockSubscriptionOfUser } from "@/server/modules/subscription/queries/lock-subscription-of-user";
import { anonymiseUser } from "@/server/modules/users/queries/anonymise-user";

export type EraseAccountResult =
  /**
   * `email` is the address the account had, for the last letter;
   * `connections` are the deleted ones, whose access is still to be revoked.
   */
  | {
      kind: "erased";
      email: string;
      tokenVersion: number;
      connections: IntegrationConnection[];
    }
  /** Too long on a lock or a statement; nothing was written. */
  | { kind: "busy" }
  /** Deleted already, or the password or sessions changed since the proof. */
  | { kind: "account_changed" }
  /** More would be forfeited than the person confirmed. */
  | { kind: "balance_changed"; current: ForfeitAmount }
  /** A charge or a resume left a recurrent that would go on charging. */
  | { kind: "subscription_not_cancelled" };

/**
 * A heavy account or a lock somebody holds must not keep the payment path of
 * the account waiting: the deletion gives up and can be asked for again.
 */
const LOCK_TIMEOUT = "5s";
const STATEMENT_TIMEOUT = "15s";
/** Lock timeout, statement timeout, deadlock: rolled back, worth a retry. */
const BUSY_CODES: ReadonlySet<unknown> = new Set(["55P03", "57014", "40P01"]);

const isBusy = (error: unknown): boolean =>
  causeChain(error).some((link) => BUSY_CODES.has(link.code));

/** Rolls the transaction back: nothing of a refused deletion may stay. */
class AccountChangedError extends Error {
  constructor() {
    super("The account changed since the caller proved who they are");
    this.name = "AccountChangedError";
  }
}

class BalanceChangedError extends Error {
  readonly current: ForfeitAmount;

  constructor(current: ForfeitAmount) {
    super("The balance grew past what the person agreed to forfeit");
    this.name = "BalanceChangedError";
    this.current = current;
  }
}

class LiveRecurrentError extends Error {
  constructor() {
    super("A live recurrent appeared while the account was being deleted");
    this.name = "LiveRecurrentError";
  }
}

/**
 * Erases the account in ONE transaction. The lock order, which every other
 * writer of these rows keeps:
 *
 * 1. `lockSubscriptionOfUser` (`pay`, `recurrent`, the crons, a cancel);
 * 2. the account's `Referral` rows (`reconcileReferral`: before balances);
 * 3. its sign-ins in flight (a sign-in: attempt, then account);
 * 4. the `User` row, FOR NO KEY UPDATE and never FOR UPDATE: a `Transaction`
 *    insert takes KEY SHARE on it while it holds other locks of ours;
 * 5. payment intents, then the `Balance` row (a top-up: intent, then balance);
 * 6. projects, memory, chats (a charge: balance, then KEY SHARE on the chat).
 *
 * The CloudPayments webhooks rely on 1 and 5 being held and on every
 * subscription row being closed here (`server/webhooks/cloudpayments/`).
 */
export const eraseAccount = async ({
  userId,
  tokenVersion,
  expectedForfeitMinor,
}: {
  userId: string;
  /** Read together with the proof of who asks. */
  tokenVersion: number;
  /** The remainder the person was shown and agreed to lose. */
  expectedForfeitMinor?: number;
}): Promise<EraseAccountResult> => {
  try {
    return await db.transaction(async (tx): Promise<EraseAccountResult> => {
      const now = new Date();
      await tx.execute(sql.raw(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT}'`));
      await tx.execute(
        sql.raw(`SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`)
      );
      await lockSubscriptionOfUser({ userId }, tx);
      await settleReferralsOfDeletedAccount({ userId, now }, tx);

      const [before] = await tx
        .select({ email: user.email })
        .from(user)
        .where(eq(user.id, userId));
      if (!before) {
        return { kind: "account_changed" };
      }
      await lockSignInsOfAccount({ userId, email: before.email }, tx);
      const [account] = await tx
        .select()
        .from(user)
        .where(eq(user.id, userId))
        .for("no key update");
      if (account.deletedAt || account.tokenVersion !== tokenVersion) {
        throw new AccountChangedError();
      }
      if (await hasLiveRecurrent(userId, tx)) {
        throw new LiveRecurrentError();
      }

      await closeIntentsOfDeletedAccount({ userId, now }, tx);
      const unconfirmed = await forfeitBalance(
        { userId, confirmedMinor: expectedForfeitMinor },
        tx
      );
      if (unconfirmed) {
        throw new BalanceChangedError(unconfirmed);
      }
      await closeSubscriptionsOfDeletedAccount({ userId, now }, tx);
      const newVersion = await anonymiseUser({ account, now }, tx);
      await deleteSignInData({ userId, email: account.email }, tx);
      // Read before they go: they are revoked only once this has committed.
      const connections = await tx
        .select()
        .from(integrationConnection)
        .where(eq(integrationConnection.userId, userId));
      await deleteAccountContent(userId, tx);

      return {
        kind: "erased",
        email: account.email,
        tokenVersion: newVersion,
        connections,
      };
    });
  } catch (error) {
    if (error instanceof LiveRecurrentError) {
      return { kind: "subscription_not_cancelled" };
    }
    if (error instanceof BalanceChangedError) {
      return { kind: "balance_changed", current: error.current };
    }
    if (error instanceof AccountChangedError) {
      return { kind: "account_changed" };
    }
    if (isBusy(error)) {
      console.error("[account-deletion] gave up, the database is busy", {
        userId,
      });
      return { kind: "busy" };
    }
    throw error;
  }
};
