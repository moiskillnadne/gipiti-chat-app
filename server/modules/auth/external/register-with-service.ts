import type { DatabaseExecutor } from "@/server/db/connection";
import type { SignInAttempt, User } from "@/server/db/schema";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import {
  isAppAttempt,
  readAppAttempt,
} from "@/server/modules/auth/external/app-sign-in";
import { lockOpenSignIn } from "@/server/modules/auth/external/queries/sign-in-attempts";
import {
  findIdentityOwner,
  insertIdentity,
  lockServiceAccount,
  type ServiceAccountKey,
} from "@/server/modules/auth/external/queries/user-identities";
import type { RegistrationContext } from "@/server/modules/auth/external/registration-context";
import { issueTicket } from "@/server/modules/auth/external/tickets";
import { registerExternalUser } from "@/server/modules/auth/register-user";
import {
  grantDeferredWelcomeBonus,
  grantEmailVerificationBonus,
} from "@/server/modules/billing/balance";

/** The attempt was finished or expired meanwhile. */
class AttemptClosedError extends Error {
  constructor() {
    super("The sign-in attempt is closed");
    this.name = "AttemptClosedError";
  }
}

/** Another transaction linked this service account first. */
class IdentityTakenError extends Error {
  constructor() {
    super("The service account is linked already");
    this.name = "IdentityTakenError";
  }
}

export type RegisterWithServiceResult =
  | { status: "signed_in"; ticket: string }
  | { status: "signup_closed" }
  | { status: "rate_limited" }
  | { status: "unavailable" }
  | { status: "disposable_email" }
  | { status: "expired" }
  /** Lost a race: resolve the case again. */
  | { status: "raced" };

/**
 * The bonus of a proven mailbox, for an account that was born with one.
 * Best-effort and idempotent, as after a verification code.
 */
export const grantEmailBonusSafely = async (userId: string): Promise<void> => {
  try {
    await grantEmailVerificationBonus(userId);
  } catch (error) {
    console.error("[external-sign-in] could not grant the email bonus", {
      userId,
      ...describeErrorSafely(error),
    });
  }
};

/**
 * Creates the account, its identity and its ticket in one transaction, the
 * attempt row locked first.
 */
export const registerWithService = async ({
  attempt,
  key,
  email,
  isEmailVerified,
  context,
}: {
  attempt: SignInAttempt;
  key: ServiceAccountKey;
  email: string;
  /** True when our code was entered; the attempt must then still say so. */
  isEmailVerified: boolean;
  context: RegistrationContext;
}): Promise<RegisterWithServiceResult> => {
  let ticket = "";
  const app = readAppAttempt(attempt);
  // Never an account of the website for a trip the app started.
  if (isAppAttempt(attempt) && !app) {
    return { status: "unavailable" };
  }

  const beforeSignupLocks = async (tx: DatabaseExecutor): Promise<void> => {
    const locked = await lockOpenSignIn(tx, attempt.id, new Date());
    const isStillProven =
      !isEmailVerified ||
      (Boolean(locked?.codeVerifiedAt) && locked?.email === email);
    if (!(locked && isStillProven)) {
      throw new AttemptClosedError();
    }
    await lockServiceAccount(tx, key);
    if (await findIdentityOwner(key, tx)) {
      throw new IdentityTakenError();
    }
  };
  const afterInsert = async (
    tx: DatabaseExecutor,
    created: User
  ): Promise<void> => {
    await insertIdentity(tx, {
      ...key,
      userId: created.id,
      email: attempt.providerEmail,
    });
    ticket = await issueTicket(tx, {
      attemptId: attempt.id,
      userId: created.id,
      tokenVersion: created.tokenVersion,
    });
    // An account of the app is paid its welcome grant when the address is
    // proven. Our code has just done that, and no later step would: it is
    // credited with the account, or neither is written.
    if (app && isEmailVerified) {
      await grantDeferredWelcomeBonus(created.id, tx);
    }
  };

  try {
    const result = await registerExternalUser({
      ...context,
      email,
      isEmailVerified,
      hooks: { beforeSignupLocks, afterInsert },
      signupPlatform: app?.platform,
    });

    switch (result.status) {
      case "registered":
        if (isEmailVerified) {
          await grantEmailBonusSafely(result.account.id);
        }
        return { status: "signed_in", ticket };
      case "user_exists":
        return { status: "raced" };
      case "signup_disabled":
        return { status: "signup_closed" };
      case "limiter_unavailable":
        return { status: "unavailable" };
      default:
        return { status: result.status };
    }
  } catch (error) {
    if (error instanceof IdentityTakenError) {
      return { status: "raced" };
    }
    if (error instanceof AttemptClosedError) {
      return { status: "expired" };
    }
    throw error;
  }
};
