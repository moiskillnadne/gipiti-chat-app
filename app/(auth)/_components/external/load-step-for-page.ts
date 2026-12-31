import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { loadExternalSignInStep } from "@/app/(auth)/external-sign-in-actions";
import { buildLoginResultPath } from "@/lib/auth/external-sign-in-paths";
import { findAppSignInOfBrowser } from "@/server/modules/auth/external/app-return";
import { APP_RETURN_PATH } from "@/server/modules/auth/external/app-sign-in";
import { BROWSER_COOKIE_NAME } from "@/server/modules/auth/external/browser-cookie";

/** Set on the request of a server action, which renders the page again. */
const ACTION_HEADER = "next-action";

export type SignInStepData = Awaited<ReturnType<typeof loadExternalSignInStep>>;

/**
 * The step `/login/confirm` and `/login/email` show. With nothing to finish a
 * visit goes to `/login`, or back to the app when the browser's attempt is the
 * app's. The render that follows an action does not: the
 * action spends the attempt, and the screen on the page finishes by itself.
 */
export const loadStepForPage = async (): Promise<SignInStepData> => {
  const step = await loadExternalSignInStep();
  if (step.status === "none" && !(await headers()).has(ACTION_HEADER)) {
    const browserSecret = (await cookies()).get(BROWSER_COOKIE_NAME)?.value;
    redirect(
      (await findAppSignInOfBrowser(browserSecret))
        ? APP_RETURN_PATH
        : buildLoginResultPath("expired", null)
    );
  }

  return step;
};
