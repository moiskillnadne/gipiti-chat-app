import { ORPCError } from "@orpc/server";
import { redirect } from "next/navigation";

const LOGIN_PATH = "/login";

/**
 * Runs the page's reads through the in-process API caller. The page has
 * already checked the session with `auth()`, so a 401 from the API means the
 * session stopped counting between the two (the account was deleted, or its
 * sessions were ended): the visitor goes to the login page, as a signed-out
 * visitor does, instead of getting an error page. Anything else, including
 * Next's own control-flow errors, is rethrown unchanged.
 */
export const withLoginRedirect = async <TResult>(
  load: () => Promise<TResult>
): Promise<TResult> => {
  try {
    return await load();
  } catch (error) {
    if (error instanceof ORPCError && error.code === "UNAUTHORIZED") {
      redirect(LOGIN_PATH);
    }

    throw error;
  }
};
