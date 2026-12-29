import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { loadExternalSignInStep } from "@/app/(auth)/external-sign-in-actions";
import { buildLoginResultPath } from "@/lib/auth/external-sign-in-paths";

/** Set on the request of a server action, which renders the page again. */
const ACTION_HEADER = "next-action";

export type SignInStepData = Awaited<ReturnType<typeof loadExternalSignInStep>>;

/**
 * The step `/login/confirm` and `/login/email` show. With nothing to finish a
 * visit goes to `/login`. The render that follows an action does not: the
 * action spends the attempt, and the screen on the page finishes by itself.
 */
export const loadStepForPage = async (): Promise<SignInStepData> => {
  const step = await loadExternalSignInStep();
  if (step.status === "none" && !(await headers()).has(ACTION_HEADER)) {
    redirect(buildLoginResultPath("expired", null));
  }

  return step;
};
