"use server";

import { cookies, headers } from "next/headers";
import { z } from "zod";
import {
  attemptGone,
  completeAppSignIn,
  type ToAppResult,
} from "@/app/(auth)/_lib/leave-for-app";
import { REFERRAL_COOKIE_NAME } from "@/lib/auth/referral-cookie";
import { getSafeRedirectPath } from "@/lib/auth/safe-redirect-path";
import {
  SIGN_IN_RESULT_COOKIE_MAX_AGE_SECONDS,
  SIGN_IN_RESULT_COOKIE_NAME,
  serializeSignInResult,
} from "@/lib/auth/sign-in-result-cookie";
import { UTM_COOKIE_NAME } from "@/lib/utm/constants";
import { isDevelopmentEnvironment } from "@/server/env";
import { getClientIp } from "@/server/http/client-ip";
import { isAppAttempt } from "@/server/modules/auth/external/app-sign-in";
import {
  BROWSER_COOKIE_NAME,
  BROWSER_COOKIE_OPTIONS,
  renewedCookieMaxAge,
} from "@/server/modules/auth/external/browser-cookie";
import { finishWithCode } from "@/server/modules/auth/external/finish-with-code";
import { openExternalSession } from "@/server/modules/auth/external/open-session";
import {
  type RegistrationContext,
  readRegistrationContext,
} from "@/server/modules/auth/external/registration-context";
import {
  type SendSignInCodeResult,
  sendSignInCode,
} from "@/server/modules/auth/external/sign-in-code";
import { logSignInFailure } from "@/server/modules/auth/external/sign-in-log";
import {
  findStepAttempt,
  loadSignInStep,
  type SignInStep,
  type StepAttempt,
} from "@/server/modules/auth/external/sign-in-step";
import {
  type SubmitSignInCodeResult,
  submitSignInCode,
} from "@/server/modules/auth/external/submit-sign-in-code";
import { normalizeEmail } from "@/server/modules/auth/normalize-email";
import { getAppOrigin } from "@/server/modules/integrations/integration-config";

// The pages `/login/confirm` and `/login/email` talk to the server through
// these. Which attempt they act on comes from the httpOnly cookie alone.

export type SignInEmailActionResult =
  | SendSignInCodeResult
  | { status: "invalid_email" }
  /** The attempt is gone: start again from `/login`. */
  | { status: "expired" }
  | ToAppResult
  | { status: "failed" };

export type SignInCodeActionResult =
  | Exclude<SubmitSignInCodeResult, { status: "signed_in" }>
  | { status: "signed_in"; redirectTo: string }
  | ToAppResult
  | { status: "invalid_data" }
  | { status: "failed" };

const emailSchema = z.object({ email: z.string().trim().email().max(320) });

const codeSchema = z.object({
  code: z.string().regex(/^\d{6}$/),
  isWipeAcknowledged: z.boolean(),
});

const readBrowserSecret = async (): Promise<string | undefined> =>
  (await cookies()).get(BROWSER_COOKIE_NAME)?.value;

const readContext = async (): Promise<RegistrationContext> => {
  const cookieStore = await cookies();

  return await readRegistrationContext({
    headers: await headers(),
    getCookie: (name) => cookieStore.get(name)?.value,
  });
};

export const loadExternalSignInStep = async (): Promise<SignInStep> => {
  try {
    return await loadSignInStep(await readBrowserSecret());
  } catch (error) {
    logSignInFailure("load", null, error);

    return { status: "none" };
  }
};

const sendTo = async (
  found: StepAttempt,
  email: string
): Promise<SendSignInCodeResult> => {
  const result = await sendSignInCode({
    attempt: found.attempt,
    email,
    ip: getClientIp(await headers()),
  });
  const secret = await readBrowserSecret();
  // The code may outlive the cookie set on the way back from the service.
  if (result.status === "sent" && secret) {
    (await cookies()).set(BROWSER_COOKIE_NAME, secret, {
      ...BROWSER_COOKIE_OPTIONS,
      maxAge: renewedCookieMaxAge(found.attempt.stateUsedAt),
    });
  }

  return result;
};

/** For the page that asks the address because the service gave none. */
export const submitSignInEmail = async (input: {
  email: string;
}): Promise<SignInEmailActionResult> => {
  try {
    const parsed = emailSchema.safeParse(input);
    if (!parsed.success) {
      return { status: "invalid_email" };
    }
    const found = await findStepAttempt(await readBrowserSecret());
    if (!found) {
      return await attemptGone(await readBrowserSecret());
    }
    // An address the service named is not the visitor's to change.
    if (found.attempt.providerEmail !== null) {
      return { status: "expired" };
    }

    return await sendTo(found, normalizeEmail(parsed.data.email));
  } catch (error) {
    logSignInFailure("email", null, error);

    return { status: "failed" };
  }
};

export const resendSignInCode = async (): Promise<SignInEmailActionResult> => {
  try {
    const found = await findStepAttempt(await readBrowserSecret());
    const email = found?.attempt.providerEmail ?? found?.attempt.email;
    if (!(found && email)) {
      return await attemptGone(await readBrowserSecret());
    }

    return await sendTo(found, email);
  } catch (error) {
    logSignInFailure("resend", null, error);

    return { status: "failed" };
  }
};

/** Opens the session of a finished sign-in and leaves what the client reads. */
const completeSignIn = async (
  result: SubmitSignInCodeResult,
  found: StepAttempt
): Promise<SignInCodeActionResult> => {
  if (isAppAttempt(found.attempt)) {
    return await completeAppSignIn(result);
  }
  if (result.status !== "signed_in") {
    return result;
  }
  if (!(await openExternalSession(result.ticket, found.provider))) {
    return { status: "failed" };
  }

  const cookieStore = await cookies();
  cookieStore.set(BROWSER_COOKIE_NAME, "", {
    ...BROWSER_COOKIE_OPTIONS,
    maxAge: 0,
  });
  cookieStore.set(
    SIGN_IN_RESULT_COOKIE_NAME,
    serializeSignInResult({
      outcome: "success",
      method: found.provider,
      isNewAccount: result.isNewAccount,
    }),
    {
      maxAge: SIGN_IN_RESULT_COOKIE_MAX_AGE_SECONDS,
      path: "/",
      httpOnly: false,
      sameSite: "lax",
      secure: !isDevelopmentEnvironment,
    }
  );
  if (result.isNewAccount) {
    cookieStore.delete(UTM_COOKIE_NAME);
    cookieStore.delete(REFERRAL_COOKIE_NAME);
  }

  return {
    status: "signed_in",
    redirectTo: getSafeRedirectPath(found.attempt.returnTo, getAppOrigin()),
  };
};

export const submitExternalSignInCode = async (input: {
  code: string;
  /** True when the page showed the warning about the old password. */
  isWipeAcknowledged: boolean;
}): Promise<SignInCodeActionResult> => {
  try {
    const parsed = codeSchema.safeParse(input);
    if (!parsed.success) {
      return { status: "invalid_data" };
    }
    const found = await findStepAttempt(await readBrowserSecret());
    if (!found) {
      return await attemptGone(await readBrowserSecret());
    }
    const result = await submitSignInCode({
      found,
      ...parsed.data,
      context: await readContext(),
    });

    return await completeSignIn(result, found);
  } catch (error) {
    logSignInFailure("code", null, error);

    return { status: "failed" };
  }
};

/** The separate press after a right code: the warning has been seen. */
export const confirmExternalSignIn =
  async (): Promise<SignInCodeActionResult> => {
    try {
      const found = await findStepAttempt(await readBrowserSecret());
      if (!found) {
        return await attemptGone(await readBrowserSecret());
      }
      const result = await finishWithCode({
        browserHash: found.browserHash,
        isWipeAcknowledged: true,
        context: await readContext(),
      });

      return await completeSignIn(result, found);
    } catch (error) {
      logSignInFailure("confirm", null, error);

      return { status: "failed" };
    }
  };
