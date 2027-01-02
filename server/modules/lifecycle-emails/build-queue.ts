import type { EmailKind, EmailSend } from "@/server/db/schema";
import { chooseLetter } from "@/server/modules/lifecycle-emails/choose-letter";
import {
  IDEMPOTENCY_WINDOW_MS,
  MAX_ATTEMPTS,
  PENDING_WELCOME_BATCH_SIZE,
  RETRY_DELAY_SLACK_MS,
  RETRY_DELAYS_MS,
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

/** Letters 1 and 4 first: the daily limit may not reach the rest. */
const rank = ({ kind }: QueuedLetter): number => {
  if (kind === "welcome") {
    return 0;
  }

  return kind === "low_balance" ? 1 : 2;
};

const byRank = (first: QueuedLetter, second: QueuedLetter): number =>
  rank(first) - rank(second);

const isExpired = ({ attempts, createdAt }: EmailSend, now: Date): boolean =>
  attempts >= MAX_ATTEMPTS ||
  (attempts > 0 &&
    now.getTime() - createdAt.getTime() >= IDEMPOTENCY_WINDOW_MS);

/** A call that may have been accepted is repeated after a growing wait. */
const isWaitOver = ({ attempts, updatedAt }: EmailSend, now: Date): boolean =>
  attempts === 0 ||
  now.getTime() - updatedAt.getTime() >=
    RETRY_DELAYS_MS[attempts - 1] - RETRY_DELAY_SLACK_MS;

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

/**
 * The welcomes and the unfinished letters this run may send. Apart from them,
 * `held`: refused before as letters, they go after everything else so that
 * they cannot stand in its way.
 */
export const buildQueue = async (
  now: Date
): Promise<{ first: QueuedLetter[]; held: QueuedLetter[] }> => {
  const retries = (await findClaimedSends())
    .filter((send) => !isExpired(send, now) && isWaitOver(send, now))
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
  const isHeld = ({ unfinished }: QueuedLetter): boolean =>
    Boolean(unfinished?.errorCode?.startsWith(HELD_PREFIX));
  const all: QueuedLetter[] = [...welcomes, ...retries];

  return {
    first: all.filter((letter) => !isHeld(letter)).sort(byRank),
    held: all.filter(isHeld).sort(byRank),
  };
};

/**
 * The letters 2-5 that are due, chosen until the given moment. Whoever is not
 * reached comes in a later run of the hour.
 */
export const findDueTips = async (
  now: Date,
  readFlag: ReadFlag,
  deadline: number
): Promise<QueuedLetter[]> => {
  if (!isTipsHour(now)) {
    return [];
  }
  const due: QueuedLetter[] = [];
  for (const userId of await findSubscribers()) {
    if (Date.now() >= deadline) {
      break;
    }
    const facts = await loadAccountFacts(userId, {});
    // The flag is asked only about an account with a letter to get.
    const kind = facts && chooseLetter({ ...facts, isFlagOn: true }, now);
    if (kind && (await readFlag(userId)) === "on") {
      due.push({ userId, kind });
    }
  }

  return due.sort(byRank);
};
