import { redirect } from "next/navigation";
import type { Session } from "next-auth";

import { auth } from "@/server/modules/auth/next-auth";

/**
 * The sign-in gate of every page under `/account`. The layout does not run
 * again on client navigation, so each page calls this itself.
 */
export const requireAccountAccess = async (): Promise<Session> => {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  return session;
};
