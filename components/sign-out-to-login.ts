import { signOut } from "next-auth/react";

import { getTranslations } from "@/lib/i18n/translate";
import { toast } from "./toast";

/**
 * Ends this browser's session and leads to the login page. Never rejects:
 * resolves to `false`, after a toast, when the request did not get through.
 */
export const signOutToLogin = async (): Promise<boolean> => {
  try {
    await signOut({ redirectTo: "/login" });
    return true;
  } catch (error) {
    console.error("[auth] Could not sign out", error);
    const t = await getTranslations("errors");
    toast({ type: "error", description: t("api.network") });
    return false;
  }
};
