import { cookies } from "next/headers";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { readLink } from "@/server/modules/email-preferences/link-actions";
import type { LinkPurpose } from "@/server/modules/email-preferences/link-token";

import { LINK_COOKIE_NAME, LINK_HANDLED_COOKIE_NAME } from "./link-cookie";
import type { LinkViewRead } from "./link-page-state";

/** Reads what a page of a link may show. Changes nothing. */
export const readLinkPage = async (
  purpose: LinkPurpose
): Promise<{ view: LinkViewRead; isHandled: boolean }> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(LINK_COOKIE_NAME)?.value;
  const isHandled = cookieStore.has(LINK_HANDLED_COOKIE_NAME);
  if (!token) {
    return { view: null, isHandled };
  }

  try {
    return { view: await readLink({ token, purpose }), isHandled };
  } catch (error) {
    console.error(
      "[email-link] could not read the link:",
      describeErrorSafely(error)
    );

    return { view: "unreadable", isHandled };
  }
};
