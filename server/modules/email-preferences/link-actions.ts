import { isEligibleForLetters } from "@/server/modules/email-preferences/eligibility";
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
import { findEmailState } from "@/server/modules/email-preferences/queries/email-state";
import { isRecentLinkWithdrawal } from "@/server/modules/email-preferences/resubscribe-window";
import {
  restoreSubscription,
  type SubscriptionRefusal,
  setSubscription,
} from "@/server/modules/email-preferences/set-subscription";

export type LinkView = {
  maskedEmail: string;
  isSubscribed: boolean;
  /** `resubscribeByLink` would work now: offer the button only then. */
  canResubscribe: boolean;
};

type BadLink = {
  /** Not our token, one of the other purpose, or the account is gone. */
  kind: "bad_link";
};

export type LinkActionResult =
  | { kind: "done"; maskedEmail: string }
  | BadLink
  | {
      kind: "refused";
      reason: SubscriptionRefusal | "no_recent_unsubscribe";
    };

export type UnsubscribeResult =
  | { kind: "done"; maskedEmail: string; canResubscribe: boolean }
  | BadLink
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

const readResubscribable = async (
  userId: string,
  account: LettersAccount
): Promise<{ isSubscribed: boolean; canResubscribe: boolean }> => {
  const [consent, state] = await Promise.all([
    findLatestConsent(userId),
    findEmailState(userId),
  ]);

  return {
    isSubscribed: consent?.isGranted ?? false,
    canResubscribe:
      isRecentLinkWithdrawal(consent, new Date()) &&
      isEligibleForLetters(account) &&
      !state?.stoppedAt,
  };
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

  const { isSubscribed, canResubscribe } = await readResubscribable(
    found.userId,
    found.account
  );

  return {
    maskedEmail: maskAddress(found.account.email),
    isSubscribed,
    // Only an unsubscribe link takes an unsubscribe back.
    canResubscribe: purpose === "unsubscribe" && canResubscribe,
  };
};

/** From the page (`email_link`) or a mail program's POST (`one_click`). */
export const unsubscribeByLink = async (
  token: string,
  source: "email_link" | "one_click"
): Promise<UnsubscribeResult> => {
  const found = await findLinkAccount(token, "unsubscribe");
  if (!found) {
    return { kind: "bad_link" };
  }

  const result = await setSubscription({
    userId: found.userId,
    isSubscribed: false,
    source,
  });
  if (result.kind !== "ok") {
    return result;
  }

  const { canResubscribe } = await readResubscribable(
    found.userId,
    found.account
  );

  return {
    kind: "done",
    maskedEmail: maskAddress(found.account.email),
    canResubscribe,
  };
};

/**
 * "Вернуть советы", on the page that has just unsubscribed. Refused with
 * `no_recent_unsubscribe` unless a link unsubscribed within the last hour or
 * the account is subscribed already.
 */
export const resubscribeByLink = async (
  token: string,
  textVersion: string
): Promise<LinkActionResult> => {
  const found = await findLinkAccount(token, "unsubscribe");
  if (!found) {
    return { kind: "bad_link" };
  }

  const result = await restoreSubscription({
    userId: found.userId,
    textVersion,
  });

  return result.kind === "ok"
    ? { kind: "done", maskedEmail: maskAddress(found.account.email) }
    : result;
};

/** The button of the page the welcome letter opens. */
export const subscribeByLink = async (
  token: string,
  textVersion: string
): Promise<LinkActionResult> => {
  const found = await findLinkAccount(token, "subscribe");
  if (!found) {
    return { kind: "bad_link" };
  }

  const result = await setSubscription({
    userId: found.userId,
    isSubscribed: true,
    source: "email_link",
    textVersion,
  });

  return result.kind === "ok"
    ? { kind: "done", maskedEmail: maskAddress(found.account.email) }
    : result;
};
