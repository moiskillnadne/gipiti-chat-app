import { signOut } from "next-auth/react";

import { undoToast } from "@/components/memory/hooks/memory-stores";
import { endSession } from "@/lib/auth/end-session";
import { getTranslations } from "@/lib/i18n/translate";
import { toast } from "./toast";

const LOGIN_PATH = "/login";

/** Asked with plain `fetch`: `getSession` answers null to a failure too. */
const hasSession = async (): Promise<boolean> => {
  const response = await fetch("/api/auth/session", { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Session check answered ${response.status}`);
  }
  const session: { user?: unknown } | null = await response.json();

  return Boolean(session?.user);
};

/**
 * Ends this browser's session and leads to the login page. Never rejects:
 * resolves to `false`, after a toast, when the request did not get through or
 * the session would not end.
 */
export const signOutToLogin = async (): Promise<boolean> => {
  try {
    // A fact still waiting for its "undo" must be deleted with the session.
    await undoToast.commit();
    const isSignedOut = await endSession({
      signOut: async () => {
        await signOut({ redirect: false, redirectTo: LOGIN_PATH });
      },
      hasSession,
    });
    if (!isSignedOut) {
      throw new Error("The session outlived the sign-out");
    }
    // A full load, which also drops whatever is still in flight.
    window.location.assign(LOGIN_PATH);
    return true;
  } catch (error) {
    console.error("[auth] Could not sign out", error);
    const t = await getTranslations("errors");
    toast({ type: "error", description: t("api.network") });
    return false;
  }
};
