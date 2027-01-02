import { cookies } from "next/headers";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { readLink } from "@/server/modules/email-preferences/link-actions";
import type { LinkPurpose } from "@/server/modules/email-preferences/link-token";

import { LINK_COOKIE_NAME, LINK_HANDLED_COOKIE_NAME } from "./link-cookie";
import type { LinkViewRead } from "./link-page-state";
import { getTokenFingerprint } from "./token-fingerprint";

/** Reads what a page of a link may show. Changes nothing. */
export const readLinkPage = async (
  purpose: LinkPurpose
): Promise<{
  view: LinkViewRead;
  isHandled: boolean;
  /** Goes with every action of the page; empty without a token. */
  fingerprint: string;
}> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(LINK_COOKIE_NAME)?.value;
  const isHandled = cookieStore.has(LINK_HANDLED_COOKIE_NAME);
  if (!token) {
    return { view: null, isHandled, fingerprint: "" };
  }
  const fingerprint = getTokenFingerprint(token);

  try {
    return {
      view: await readLink({ token, purpose }),
      isHandled,
      fingerprint,
    };
  } catch (error) {
    console.error(
      "[email-link] could not read the link:",
      describeErrorSafely(error)
    );

    return { view: "unreadable", isHandled, fingerprint };
  }
};
