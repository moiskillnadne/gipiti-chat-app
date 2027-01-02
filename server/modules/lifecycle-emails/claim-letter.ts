import { db } from "@/server/db/connection";
import type { EmailKind, EmailSend } from "@/server/db/schema";
import type { SendLifecycleEmailParams } from "@/server/modules/email/send-lifecycle-email";
import { lockLettersAccount } from "@/server/modules/email-preferences/queries/account";
import {
  chooseLetter,
  isWelcomeDue,
} from "@/server/modules/lifecycle-emails/choose-letter";
import {
  DAILY_LETTER_LIMIT,
  DAILY_TIP_LIMIT,
} from "@/server/modules/lifecycle-emails/config";
import { dedupeKey } from "@/server/modules/lifecycle-emails/dedupe-key";
import { startOfUtcDay } from "@/server/modules/lifecycle-emails/moscow-time";
import { loadAccountFacts } from "@/server/modules/lifecycle-emails/queries/facts";
import {
  countLettersSince,
  deleteSend,
  insertClaim,
  startAttempt,
} from "@/server/modules/lifecycle-emails/queries/sends";
import { renderLetter } from "@/server/modules/lifecycle-emails/render-letter";

export type Claim = { send: EmailSend; params: SendLifecycleEmailParams };

type ClaimInput = {
  userId: string;
  kind: EmailKind;
  /** The unfinished row of a retry. */
  unfinished?: EmailSend;
  isFlagOn: boolean;
  isAppPageShown: boolean;
};

/**
 * The last check and the claim, as one step under the lock that the deletion of
 * an account and the writers of consents take. Null: nothing to send. The call
 * itself is made after the transaction.
 */
export const claimLetter = async ({
  userId,
  kind,
  unfinished,
  isFlagOn,
  isAppPageShown,
}: ClaimInput): Promise<Claim | null> =>
  await db.transaction(async (tx): Promise<Claim | null> => {
    await lockLettersAccount(userId, tx);
    const now = new Date();
    const account = await loadAccountFacts(userId, {
      executor: tx,
      ownKey: unfinished?.dedupeKey,
    });
    if (!account) {
      return null;
    }
    const facts = { ...account, isFlagOn };
    const key = dedupeKey(kind, facts);
    const isDue =
      kind === "welcome"
        ? isWelcomeDue(facts)
        : chooseLetter(facts, now) === kind;
    if (!isDue || (unfinished && unfinished.dedupeKey !== key)) {
      // A row that was only ever refused stands for nothing.
      if (unfinished?.attempts === 0) {
        await deleteSend(unfinished.id, tx);
      }

      return null;
    }
    const today = await countLettersSince(startOfUtcDay(now), key, tx);
    const isTipLimitReached =
      kind !== "welcome" && today.tips >= DAILY_TIP_LIMIT;
    if (today.all >= DAILY_LETTER_LIMIT || isTipLimitReached) {
      return null;
    }
    const params = renderLetter({
      kind,
      facts: account,
      now,
      isAppPageShown,
      idempotencyKey: key,
    });
    const send = unfinished
      ? await startAttempt(unfinished, now, tx)
      : await insertClaim({ userId, kind, dedupeKey: key, now }, tx);

    return send ? { send, params } : null;
  });
