import type { ExternalProviderId } from "@/server/modules/auth/external/provider-id";
import { logSignInFailure } from "@/server/modules/auth/external/sign-in-log";
import { signIn } from "@/server/modules/auth/next-auth";
import {
  hasSignInEndedWithoutSession,
  type SignInOutcome,
} from "@/server/modules/auth/sign-in-outcome";

/**
 * Turns a ticket into the web session cookie. Call it from a route handler or
 * a server action only. False when no session was opened.
 */
export const openExternalSession = async (
  ticket: string,
  provider: ExternalProviderId
): Promise<boolean> => {
  try {
    const outcome: SignInOutcome = await signIn("external-identity", {
      ticket,
      redirect: false,
    });

    return !hasSignInEndedWithoutSession(outcome);
  } catch (error) {
    logSignInFailure("session", provider, error);

    return false;
  }
};
