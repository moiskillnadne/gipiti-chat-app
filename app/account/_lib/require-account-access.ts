import { notFound, redirect } from "next/navigation";
import type { Session } from "next-auth";

import { auth } from "@/server/modules/auth/next-auth";
import { checkAccountRedesignFlag } from "./check-account-redesign-flag";

/**
 * The gate of every page under `/account`: a signed-out visitor goes to the
 * login, and with the flag off the page does not exist. The layout does not
 * run again on client navigation, so each page calls this itself.
 */
export const requireAccountAccess = async (): Promise<Session> => {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  if (!(await checkAccountRedesignFlag())) {
    notFound();
  }

  return session;
};
