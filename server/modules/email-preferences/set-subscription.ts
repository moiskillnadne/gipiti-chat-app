import {
  type ConsentWording,
  isConsentTextVersion,
} from "@/lib/email-preferences/consent-text";
import { db } from "@/server/db/connection";
import type { EmailConsentSource } from "@/server/db/schema";
import { isLettersAccount } from "@/server/modules/email-preferences/eligibility";
import { lockLettersAccount } from "@/server/modules/email-preferences/queries/account";
import {
  findLatestConsent,
  insertConsent,
} from "@/server/modules/email-preferences/queries/consents";
import { findEmailState } from "@/server/modules/email-preferences/queries/email-state";

export type SubscriptionRefusal =
  /** No wording version, or not one of the screen it came from. */
  | "unknown_text_version"
  /** Deleted, bonus withheld, or the letters are stopped for good. */
  | "email_preferences_unavailable"
  | "email_not_verified";

export type SetSubscriptionResult =
  | { kind: "ok" }
  | { kind: "refused"; reason: SubscriptionRefusal };

export type SetSubscriptionInput = {
  userId: string;
  isSubscribed: boolean;
  source: EmailConsentSource;
  /** Required to grant: the version of the wording the user was shown. */
  textVersion?: string;
};

/**
 * The wording shown at each source a consent may come from. The link of a
 * letter opens two screens.
 */
const WORDINGS_BY_SOURCE: Partial<
  Record<EmailConsentSource, readonly ConsentWording[]>
> = {
  verify_page: ["checkbox"],
  chat_banner: ["banner"],
  account: ["account"],
  email_link: ["subscribe_page", "resubscribe"],
};

const isShownWording = (
  textVersion: string | undefined,
  source: EmailConsentSource
): boolean =>
  textVersion !== undefined &&
  (WORDINGS_BY_SOURCE[source] ?? []).some((wording) =>
    isConsentTextVersion(textVersion, wording)
  );

/**
 * Gives or withdraws the consent to GIPITI's letters. A row is written only
 * when the state changes, so a repeat does nothing. Granting needs an account
 * that may get letters; withdrawing always works. The flag is the caller's to
 * check. Creates no `EmailState` row: a missing one means the job has not yet
 * decided about the welcome letter.
 */
export const setSubscription = async ({
  userId,
  isSubscribed,
  source,
  textVersion,
}: SetSubscriptionInput): Promise<SetSubscriptionResult> => {
  if (isSubscribed && !isShownWording(textVersion, source)) {
    return { kind: "refused", reason: "unknown_text_version" };
  }

  return await db.transaction(async (tx): Promise<SetSubscriptionResult> => {
    const account = await lockLettersAccount(userId, tx);

    if (isSubscribed) {
      const state = await findEmailState(userId, tx);
      if (!isLettersAccount(account) || state?.stoppedAt) {
        return { kind: "refused", reason: "email_preferences_unavailable" };
      }
      if (!account.emailVerified) {
        return { kind: "refused", reason: "email_not_verified" };
      }
    }

    const latest = await findLatestConsent(userId, tx);
    const wasSubscribed = latest?.isGranted ?? false;
    if (!account || wasSubscribed === isSubscribed) {
      return { kind: "ok" };
    }

    await insertConsent(
      {
        userId,
        isGranted: isSubscribed,
        email: account.email,
        source,
        textVersion: isSubscribed ? (textVersion ?? null) : null,
      },
      tx
    );

    return { kind: "ok" };
  });
};
