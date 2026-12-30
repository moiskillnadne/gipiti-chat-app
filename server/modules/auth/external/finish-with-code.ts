import { sql } from "drizzle-orm";

import { db } from "@/server/db/connection";
import { type SignInAttempt, user } from "@/server/db/schema";
import { notifyServiceLinked } from "@/server/modules/auth/external/notify-service-linked";
import {
  findOpenSignInByBrowser,
  lockOpenSignIn,
} from "@/server/modules/auth/external/queries/sign-in-attempts";
import {
  deleteIdentities,
  findIdentityOwner,
  insertIdentity,
  lockServiceAccount,
  type ServiceAccountKey,
} from "@/server/modules/auth/external/queries/user-identities";
import {
  grantEmailBonusSafely,
  registerWithService,
} from "@/server/modules/auth/external/register-with-service";
import type { RegistrationContext } from "@/server/modules/auth/external/registration-context";
import { takeOverUnverifiedAccount } from "@/server/modules/auth/external/take-over-unverified-account";
import { issueTicket } from "@/server/modules/auth/external/tickets";
import { rememberTokenVersion } from "@/server/modules/auth/token-version";

export type FinishWithCodeResult =
  | { status: "signed_in"; ticket: string; isNewAccount: boolean }
  /** The person has not seen that the old password stops working. */
  | { status: "needs_confirmation" }
  | { status: "signup_closed" }
  | { status: "rate_limited" }
  | { status: "disposable_email" }
  | { status: "unavailable" }
  | { status: "expired" };

type LinkResult =
  | { status: "no_account" }
  | { status: "needs_confirmation" }
  | { status: "expired" }
  | {
      status: "linked";
      ticket: string;
      userId: string;
      /** The new token version, when the account was taken over. */
      takenOverVersion: number | null;
      /** The address to tell: a new way in to a confirmed account. */
      noticeTo: string | null;
    };

const keyOf = ({
  provider,
  providerUserId,
}: SignInAttempt): ServiceAccountKey | null =>
  provider && providerUserId ? { provider, providerUserId } : null;

/**
 * Adds the identity to the account that has the proven address, in one
 * transaction: the attempt row is locked first, then the account row.
 */
const linkToAccount = (
  attemptId: string,
  isWipeAcknowledged: boolean
): Promise<LinkResult> =>
  db.transaction(async (tx): Promise<LinkResult> => {
    const attempt = await lockOpenSignIn(tx, attemptId, new Date());
    const key = attempt && keyOf(attempt);
    if (!(attempt?.codeVerifiedAt && attempt.email && key)) {
      return { status: "expired" };
    }

    const [account] = await tx
      .select()
      .from(user)
      .where(sql`lower(${user.email}) = ${attempt.email}`)
      .for("no key update");
    if (!account) {
      return { status: "no_account" };
    }
    // The account's sessions were ended after the code was mailed (a reset,
    // "log out everywhere"), or the account appeared since. Say no more.
    if (attempt.accountTokenVersion !== account.tokenVersion) {
      return { status: "expired" };
    }
    if (!(account.emailVerified || isWipeAcknowledged)) {
      return { status: "needs_confirmation" };
    }

    await lockServiceAccount(tx, key);
    const owner = await findIdentityOwner(key, tx);
    if (owner && owner.userId !== account.id) {
      return { status: "expired" };
    }

    let takenOverVersion: number | null = null;
    if (account.emailVerified) {
      // The code proves the mailbox, so a newer service account replaces the
      // older one of the same service.
      await deleteIdentities(tx, account.id, key.provider);
    } else {
      takenOverVersion = await takeOverUnverifiedAccount(tx, account);
    }
    await insertIdentity(tx, {
      ...key,
      userId: account.id,
      email: attempt.providerEmail,
    });
    const ticket = await issueTicket(tx, {
      attemptId,
      userId: account.id,
      tokenVersion: takenOverVersion ?? account.tokenVersion,
    });

    return {
      status: "linked",
      ticket,
      userId: account.id,
      takenOverVersion,
      noticeTo: account.emailVerified && !owner ? account.email : null,
    };
  });

/**
 * What happens once our code was entered for the attempt of this browser: the
 * account with that address gets the identity, or one is created.
 */
export const finishWithCode = async (
  input: {
    browserHash: string;
    isWipeAcknowledged: boolean;
    context: RegistrationContext;
  },
  isRetry = false
): Promise<FinishWithCodeResult> => {
  const attempt = await findOpenSignInByBrowser(input.browserHash, new Date());
  const key = attempt && keyOf(attempt);
  if (!(attempt?.codeVerifiedAt && attempt.email && key)) {
    return { status: "expired" };
  }

  const link = await linkToAccount(attempt.id, input.isWipeAcknowledged);
  if (link.status === "linked") {
    if (link.takenOverVersion !== null) {
      await rememberTokenVersion(link.userId, link.takenOverVersion);
      await grantEmailBonusSafely(link.userId);
    }
    if (link.noticeTo) {
      await notifyServiceLinked(link.noticeTo, key.provider);
    }

    return { status: "signed_in", ticket: link.ticket, isNewAccount: false };
  }
  if (link.status !== "no_account") {
    return link;
  }

  const registration = await registerWithService({
    attempt,
    key,
    email: attempt.email,
    isEmailVerified: true,
    context: input.context,
  });
  if (registration.status === "signed_in") {
    return { ...registration, isNewAccount: true };
  }
  if (registration.status === "raced") {
    return isRetry
      ? { status: "unavailable" }
      : await finishWithCode(input, true);
  }

  return registration;
};
