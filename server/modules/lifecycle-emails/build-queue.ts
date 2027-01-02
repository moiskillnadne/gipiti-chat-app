import type { EmailKind, EmailSend } from "@/server/db/schema";
import { chooseLetter } from "@/server/modules/lifecycle-emails/choose-letter";
import {
  IDEMPOTENCY_WINDOW_MS,
  MAX_ATTEMPTS,
  PENDING_WELCOME_BATCH_SIZE,
} from "@/server/modules/lifecycle-emails/config";
import type { ReadFlag } from "@/server/modules/lifecycle-emails/flag-reader";
import {
  isTipRetryTime,
  isTipsHour,
} from "@/server/modules/lifecycle-emails/moscow-time";
import {
  findPendingWelcomes,
  findSubscribers,
} from "@/server/modules/lifecycle-emails/queries/accounts";
import { loadAccountFacts } from "@/server/modules/lifecycle-emails/queries/facts";
import {
  findClaimedSends,
  updateSend,
} from "@/server/modules/lifecycle-emails/queries/sends";
import { HELD_PREFIX } from "@/server/modules/lifecycle-emails/record-result";

export type QueuedLetter = {
  userId: string;
  kind: EmailKind;
  unfinished?: EmailSend;
};

/** The order when the daily limit is tight: letters 1 and 4 first. */
const rank = ({ kind, unfinished }: QueuedLetter): number => {
  // Refused before: after the rest, so that it cannot stand in their way.
  if (unfinished?.errorCode?.startsWith(HELD_PREFIX)) {
    return 3;
  }
  if (kind === "welcome") {
    return 0;
  }

  return kind === "low_balance" ? 1 : 2;
};

const isExpired = ({ attempts, createdAt }: EmailSend, now: Date): boolean =>
  attempts >= MAX_ATTEMPTS ||
  (attempts > 0 &&
    now.getTime() - createdAt.getTime() >= IDEMPOTENCY_WINDOW_MS);

/**
 * Gives up the unfinished letters that cannot safely be sent again: past
 * Resend's memory of the key, a call that may have been accepted would repeat.
 */
export const expireUnfinished = async (now: Date): Promise<number> => {
  const expired = (await findClaimedSends()).filter((send) =>
    isExpired(send, now)
  );
  for (const { id, userId, kind, errorCode } of expired) {
    await updateSend(id, {
      status: "failed",
      errorCode: errorCode ?? "unconfirmed",
    });
    console.error("[lifecycle-emails] letter given up", { userId, kind });
  }

  return expired.length;
};

const findDueTips = async (
  now: Date,
  readFlag: ReadFlag
): Promise<QueuedLetter[]> => {
  const due: QueuedLetter[] = [];
  for (const userId of await findSubscribers()) {
    const facts = await loadAccountFacts(userId, {});
    // The flag is asked only about an account with a letter to get.
    const kind = facts && chooseLetter({ ...facts, isFlagOn: true }, now);
    if (kind && (await readFlag(userId)) === "on") {
      due.push({ userId, kind });
    }
  }

  return due;
};

/** Every letter this run may send, in the order to send them. */
export const buildQueue = async (
  now: Date,
  readFlag: ReadFlag
): Promise<QueuedLetter[]> => {
  const retries = (await findClaimedSends())
    .filter((send) => !isExpired(send, now))
    .filter(
      (send) => send.kind === "welcome" || isTipRetryTime(send.updatedAt, now)
    )
    .map((send) => ({
      userId: send.userId,
      kind: send.kind,
      unfinished: send,
    }));
  const welcomes = (await findPendingWelcomes(PENDING_WELCOME_BATCH_SIZE)).map(
    ({ userId }) => ({ userId, kind: "welcome" as const })
  );
  const tips = isTipsHour(now) ? await findDueTips(now, readFlag) : [];

  return [...welcomes, ...retries, ...tips].sort(
    (first, second) => rank(first) - rank(second)
  );
};
