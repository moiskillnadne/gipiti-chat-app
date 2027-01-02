import {
  type ConsentWording,
  isConsentTextVersion,
} from "@/lib/email-preferences/consent-text";
import { db } from "@/server/db/connection";
import type { EmailConsent, EmailConsentSource } from "@/server/db/schema";
import { isLettersAccount } from "@/server/modules/email-preferences/eligibility";
import { lockLettersAccount } from "@/server/modules/email-preferences/queries/account";
import {
  findLatestConsent,
  insertConsent,
} from "@/server/modules/email-preferences/queries/consents";
import { findEmailState } from "@/server/modules/email-preferences/queries/email-state";
import { isRecentLinkWithdrawal } from "@/server/modules/email-preferences/resubscribe-window";

export type SubscriptionRefusal =
  /** No wording version, or not one of the screen it came from. */
  | "unknown_text_version"
  /** Deleted, bonus withheld, or the letters are stopped for good. */
  | "email_preferences_unavailable"
  | "email_not_verified";

export type SetSubscriptionResult<Reason = never> =
  | { kind: "ok" }
  | { kind: "refused"; reason: SubscriptionRefusal | Reason };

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

/** `checkLatest` refuses a change for the sake of the consent in force. */
const changeSubscription = async <Reason>(
  { userId, isSubscribed, source, textVersion }: SetSubscriptionInput,
  checkLatest?: (latest: EmailConsent | undefined) => Reason | null
): Promise<SetSubscriptionResult<Reason>> => {
  if (isSubscribed && !isShownWording(textVersion, source)) {
    return { kind: "refused", reason: "unknown_text_version" };
  }

  return await db.transaction(
    async (tx): Promise<SetSubscriptionResult<Reason>> => {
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
      const refusal = checkLatest?.(latest);
      if (refusal) {
        return { kind: "refused", reason: refusal };
      }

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
    }
  );
};

/**
 * Gives or withdraws the consent to GIPITI's letters. A row is written only
 * when the state changes, so a repeat does nothing. Granting needs an account
 * that may get letters; withdrawing always works. The flag is the caller's to
 * check. Creates no `EmailState` row: a missing one means the job has not yet
 * decided about the welcome letter.
 */
export const setSubscription = (
  input: SetSubscriptionInput
): Promise<SetSubscriptionResult> => changeSubscription<never>(input);

/**
 * Takes back an unsubscribe that a link has made within the last hour, and
 * nothing else; checked under the same lock as the write. Already subscribed is
 * `ok`, so that a repeat after a lost answer is not shown as a failure.
 */
export const restoreSubscription = ({
  userId,
  textVersion,
}: {
  userId: string;
  textVersion: string;
}): Promise<SetSubscriptionResult<"no_recent_unsubscribe">> =>
  changeSubscription(
    { userId, isSubscribed: true, source: "email_link", textVersion },
    (latest) =>
      latest?.isGranted || isRecentLinkWithdrawal(latest, new Date())
        ? null
        : "no_recent_unsubscribe"
  );
