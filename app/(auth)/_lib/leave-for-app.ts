import { cookies } from "next/headers";

import type { SignInCodeActionResult } from "@/app/(auth)/external-sign-in-actions";
import { REFERRAL_COOKIE_NAME } from "@/lib/auth/referral-cookie";
import { UTM_COOKIE_NAME } from "@/lib/utm/constants";
import {
  type AppReturn,
  findAppSignInOfBrowser,
  serializeAppReturn,
  toCodeStepAppReturn,
} from "@/server/modules/auth/external/app-return";
import { APP_RETURN_PATH } from "@/server/modules/auth/external/app-sign-in";
import {
  APP_RETURN_COOKIE_NAME,
  APP_RETURN_COOKIE_OPTIONS,
} from "@/server/modules/auth/external/browser-cookie";
import type { SubmitSignInCodeResult } from "@/server/modules/auth/external/submit-sign-in-code";

// How the code pages of the mobile app's attempt end. Not server actions: only
// `external-sign-in-actions.ts` calls these.

/** The app's trip cannot go on here: the page leaves for the app. */
export type ToAppResult = { status: "app_return"; redirectTo: string };

/**
 * Leaves the result for the route that answers with the app's address: a server
 * action's own redirect to a custom scheme is not relied on.
 */
export const leaveForApp = async (result: AppReturn): Promise<ToAppResult> => {
  (await cookies()).set(
    APP_RETURN_COOKIE_NAME,
    serializeAppReturn(result),
    APP_RETURN_COOKIE_OPTIONS
  );

  return { status: "app_return", redirectTo: APP_RETURN_PATH };
};

/** The answer when the browser has no live attempt left. */
export const attemptGone = async (
  browserSecret: string | undefined
): Promise<ToAppResult | { status: "expired" }> => {
  const app = await findAppSignInOfBrowser(browserSecret);

  return app
    ? await leaveForApp({ error: app.goneError })
    : { status: "expired" };
};

/** The end of the code step of an app's attempt: never a web session. */
export const completeAppSignIn = async (
  result: SubmitSignInCodeResult
): Promise<SignInCodeActionResult> => {
  const appReturn = toCodeStepAppReturn(result);
  // The page goes on: a wrong code, or a warning still to be read.
  if (!appReturn) {
    return result.status === "signed_in" ? { status: "failed" } : result;
  }
  if (result.status !== "signed_in") {
    return await leaveForApp(appReturn);
  }
  if (result.isNewAccount) {
    const cookieStore = await cookies();
    cookieStore.delete(UTM_COOKIE_NAME);
    cookieStore.delete(REFERRAL_COOKIE_NAME);
  }
  await leaveForApp(appReturn);

  return { status: "signed_in", redirectTo: APP_RETURN_PATH };
};
