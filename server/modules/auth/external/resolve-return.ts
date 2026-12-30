import {
  LOGIN_CONFIRM_PATH,
  LOGIN_EMAIL_PATH,
  type SignInResultCode,
} from "@/lib/auth/external-sign-in-paths";
import { db } from "@/server/db/connection";
import type { SignInAttempt } from "@/server/db/schema";
import { decideReturnCase } from "@/server/modules/auth/external/decide-return-case";
import {
  findIdentityOwner,
  type ServiceAccountKey,
  touchIdentity,
} from "@/server/modules/auth/external/queries/user-identities";
import { registerWithService } from "@/server/modules/auth/external/register-with-service";
import type { RegistrationContext } from "@/server/modules/auth/external/registration-context";
import { sendSignInCode } from "@/server/modules/auth/external/sign-in-code";
import { issueTicket } from "@/server/modules/auth/external/tickets";
import { getUserByEmail } from "@/server/modules/users/queries/get-by-email";

/** A lost race is resolved again; the next look finds the winner's rows. */
const MAX_RESOLUTIONS = 3;

export type ReturnResolution =
  | { status: "signed_in"; ticket: string; isNewAccount: boolean }
  | {
      status: "code_needed";
      page: typeof LOGIN_CONFIRM_PATH | typeof LOGIN_EMAIL_PATH;
    }
  | { status: "failed"; code: SignInResultCode };

export const resolveReturn = async (
  {
    attempt,
    key,
    context,
  }: {
    /** With the service's profile saved on it. */
    attempt: SignInAttempt;
    key: ServiceAccountKey;
    context: RegistrationContext;
  },
  resolutionsLeft = MAX_RESOLUTIONS
): Promise<ReturnResolution> => {
  const email = attempt.providerEmail;
  // The account first, the identity second: both are written in one
  // transaction, so a parallel return that commits in between shows its
  // identity. In the other order it would look like someone else's account.
  const account = email ? await getUserByEmail(email) : null;
  const owner = await findIdentityOwner(key);
  const returnCase = decideReturnCase({
    hasIdentity: owner !== null,
    hasEmail: email !== null,
    hasAccountWithEmail: account !== null,
  });

  if (owner) {
    await touchIdentity(owner.identityId);
    const ticket = await issueTicket(db, {
      attemptId: attempt.id,
      userId: owner.userId,
      tokenVersion: owner.tokenVersion,
    });

    return { status: "signed_in", ticket, isNewAccount: false };
  }
  if (returnCase === "ask_email" || !email) {
    return { status: "code_needed", page: LOGIN_EMAIL_PATH };
  }
  if (returnCase === "confirm_code") {
    // Whatever the outcome, the page shows it and offers another letter.
    await sendSignInCode({ attempt, email, ip: context.ip });

    return { status: "code_needed", page: LOGIN_CONFIRM_PATH };
  }

  const registration = await registerWithService({
    attempt,
    key,
    email,
    isEmailVerified: false,
    context,
  });
  if (registration.status === "signed_in") {
    return { ...registration, isNewAccount: true };
  }
  if (registration.status === "raced") {
    return resolutionsLeft > 1
      ? await resolveReturn({ attempt, key, context }, resolutionsLeft - 1)
      : { status: "failed", code: "unavailable" };
  }

  return { status: "failed", code: registration.status };
};
