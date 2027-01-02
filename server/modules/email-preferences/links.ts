import { emailConfig } from "@/server/integrations/resend/client";
import {
  createLinkToken,
  type LinkPurpose,
} from "@/server/modules/email-preferences/link-token";

const linkUrl = (
  path: string,
  userId: string,
  purpose: LinkPurpose
): string => {
  const query = new URLSearchParams({
    token: createLinkToken({ userId, purpose }),
  });

  return `${emailConfig.appUrl}${path}?${query.toString()}`;
};

// `/email/open` moves the token into a cookie and redirects to a page without
// it, so that no analytics on the page can see it.

/** "Отписаться" in the footer of a letter. */
export const unsubscribeUrl = (userId: string): string =>
  linkUrl("/email/open", userId, "unsubscribe");

/** The welcome letter's "Присылать советы". */
export const subscribeUrl = (userId: string): string =>
  linkUrl("/email/open", userId, "subscribe");

/** For the `List-Unsubscribe` header: a mail program POSTs here. */
export const oneClickUrl = (userId: string): string =>
  linkUrl("/api/email/unsubscribe", userId, "unsubscribe");
