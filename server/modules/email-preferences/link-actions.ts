import {
  type LinkPurpose,
  verifyLinkToken,
} from "@/server/modules/email-preferences/link-token";
import { maskAddress } from "@/server/modules/email-preferences/mask-address";
import {
  findLettersAccount,
  type LettersAccount,
} from "@/server/modules/email-preferences/queries/account";
import { findLatestConsent } from "@/server/modules/email-preferences/queries/consents";
import {
  type SubscriptionRefusal,
  setSubscription,
} from "@/server/modules/email-preferences/set-subscription";

export type LinkView = { maskedEmail: string; isSubscribed: boolean };

export type LinkActionResult =
  | { kind: "done"; maskedEmail: string }
  /** Not our token, one of the other purpose, or the account is gone. */
  | { kind: "bad_link" }
  | { kind: "refused"; reason: SubscriptionRefusal };

/** The purpose of a token we made, or null. Reads nothing. */
export const readLinkPurpose = (token: string): LinkPurpose | null =>
  verifyLinkToken(token)?.purpose ?? null;

const findLinkAccount = async (
  token: string,
  purpose: LinkPurpose
): Promise<{ userId: string; account: LettersAccount } | null> => {
  const claims = verifyLinkToken(token);
  if (claims?.purpose !== purpose) {
    return null;
  }

  const account = await findLettersAccount(claims.userId);

  return account && !account.deletedAt
    ? { userId: claims.userId, account }
    : null;
};

/** What the page of a link may show. Changes nothing. */
export const readLink = async ({
  token,
  purpose,
}: {
  token: string;
  purpose: LinkPurpose;
}): Promise<LinkView | null> => {
  const found = await findLinkAccount(token, purpose);
  if (!found) {
    return null;
  }

  const consent = await findLatestConsent(found.userId);

  return {
    maskedEmail: maskAddress(found.account.email),
    isSubscribed: consent?.isGranted ?? false,
  };
};

const changeByLink = async ({
  token,
  purpose,
  ...change
}: {
  token: string;
  purpose: LinkPurpose;
  isSubscribed: boolean;
  source: "email_link" | "one_click";
  textVersion?: string;
}): Promise<LinkActionResult> => {
  const found = await findLinkAccount(token, purpose);
  if (!found) {
    return { kind: "bad_link" };
  }

  const result = await setSubscription({ userId: found.userId, ...change });

  return result.kind === "ok"
    ? { kind: "done", maskedEmail: maskAddress(found.account.email) }
    : result;
};

/** From the page (`email_link`) or a mail program's POST (`one_click`). */
export const unsubscribeByLink = (
  token: string,
  source: "email_link" | "one_click"
): Promise<LinkActionResult> =>
  changeByLink({
    token,
    purpose: "unsubscribe",
    isSubscribed: false,
    source,
  });

/** "Вернуть советы", on the page that has just unsubscribed. */
export const resubscribeByLink = (
  token: string,
  textVersion: string
): Promise<LinkActionResult> =>
  changeByLink({
    token,
    purpose: "unsubscribe",
    isSubscribed: true,
    source: "email_link",
    textVersion,
  });

/** The button of the page the welcome letter opens. */
export const subscribeByLink = (
  token: string,
  textVersion: string
): Promise<LinkActionResult> =>
  changeByLink({
    token,
    purpose: "subscribe",
    isSubscribed: true,
    source: "email_link",
    textVersion,
  });
