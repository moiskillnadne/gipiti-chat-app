import type { SignInAttempt } from "@/server/db/schema";
import {
  isAppAttempt,
  readAppAttempt,
} from "@/server/modules/auth/external/app-sign-in";
import {
  MAX_CODE_CHECKS,
  MAX_CODES_PER_ATTEMPT,
} from "@/server/modules/auth/external/attempt-policy";
import {
  isAppSignInAvailable,
  isExternalSignInAvailable,
} from "@/server/modules/auth/external/configuration";
import { maskAddress } from "@/server/modules/auth/external/mask-address";
import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";
import { findOpenSignInByBrowser } from "@/server/modules/auth/external/queries/sign-in-attempts";
import { isSecretShaped } from "@/server/modules/auth/external/secrets";
import { secondsUntilNextCode } from "@/server/modules/auth/external/sign-in-code";
import { hashToken } from "@/server/modules/auth/reset-token";
import { getUserByEmail } from "@/server/modules/users/queries/get-by-email";

export type StepAttempt = {
  attempt: SignInAttempt;
  provider: ExternalProviderId;
  browserHash: string;
};

/** The attempt the browser's cookie names, while its service is switched on. */
export const findStepAttempt = async (
  browserSecret: string | undefined
): Promise<StepAttempt | null> => {
  if (!isSecretShaped(browserSecret)) {
    return null;
  }
  const browserHash = hashToken(browserSecret);
  const attempt = await findOpenSignInByBrowser(browserHash, new Date());
  if (!attempt?.provider) {
    return null;
  }
  // An attempt of the app that cannot be read has no platform: it is off.
  if (
    isAppAttempt(attempt) &&
    !(await isAppSignInAvailable(readAppAttempt(attempt)?.platform ?? null))
  ) {
    return null;
  }

  return (await isExternalSignInAvailable(attempt.provider))
    ? { attempt, provider: attempt.provider, browserHash }
    : null;
};

/** Why the attempt has no code that could be entered. */
export type CodeProblem = "not_sent" | "expired" | "too_many_attempts";

/** Set for the mobile app's trip: its pages offer no other way out. */
type OfApp = { isApp?: true };

export type SignInStep =
  /** Nothing to finish: back to `/login`. */
  | { status: "none" }
  /** The service gave no address. */
  | ({ status: "email"; provider: ExternalProviderId } & OfApp)
  | (OfApp & {
      status: "code";
      provider: ExternalProviderId;
      /** Masked when the service named it, whole when the person typed it. */
      email: string;
      isEmailFromService: boolean;
      /** Say that the old password stops working and API keys are revoked. */
      needsWipeWarning: boolean;
      /** False: no letter left, or its code is dead. */
      hasLiveCode: boolean;
      /** Why, when it is false. Read from the attempt alone. */
      codeProblem: CodeProblem | null;
      resendInSeconds: number;
      canResend: boolean;
    })
  /** The code was entered; one more press finishes. */
  | (OfApp & {
      status: "confirm";
      provider: ExternalProviderId;
      needsWipeWarning: boolean;
    });

const isUnverifiedAccount = async (email: string): Promise<boolean> => {
  const account = await getUserByEmail(email);

  return account !== null && !account.emailVerified;
};

const readCodeProblem = ({
  codeHash,
  codeAttempts,
  codeExpiresAt,
}: SignInAttempt): CodeProblem | null => {
  if (codeHash === null) {
    return "not_sent";
  }
  if (codeAttempts >= MAX_CODE_CHECKS) {
    return "too_many_attempts";
  }

  return (codeExpiresAt?.getTime() ?? 0) > Date.now() ? null : "expired";
};

/** What `/login/confirm` and `/login/email` show. */
export const loadSignInStep = async (
  browserSecret: string | undefined
): Promise<SignInStep> => {
  const found = await findStepAttempt(browserSecret);
  if (!found) {
    return { status: "none" };
  }
  const { attempt, provider } = found;
  const ofApp: OfApp = isAppAttempt(attempt) ? { isApp: true } : {};

  if (attempt.codeVerifiedAt && attempt.email) {
    return {
      ...ofApp,
      status: "confirm",
      provider,
      needsWipeWarning: await isUnverifiedAccount(attempt.email),
    };
  }

  const email = attempt.providerEmail ?? attempt.email;
  if (!email) {
    return { ...ofApp, status: "email", provider };
  }
  const isEmailFromService = attempt.providerEmail !== null;
  const codeProblem = readCodeProblem(attempt);

  return {
    ...ofApp,
    status: "code",
    provider,
    email: isEmailFromService ? maskAddress(email) : email,
    isEmailFromService,
    // Only for an address the service named: before a right code nothing may
    // say whether an address the person typed has an account.
    needsWipeWarning: isEmailFromService && (await isUnverifiedAccount(email)),
    hasLiveCode: codeProblem === null,
    codeProblem,
    resendInSeconds: secondsUntilNextCode(attempt),
    canResend: attempt.codesSent < MAX_CODES_PER_ATTEMPT,
  };
};
