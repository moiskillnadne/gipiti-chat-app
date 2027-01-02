import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { sendLifecycleEmail } from "@/server/modules/email/send-lifecycle-email";
import type { QueuedLetter } from "@/server/modules/lifecycle-emails/build-queue";
import { claimLetter } from "@/server/modules/lifecycle-emails/claim-letter";
import {
  RUN_DEADLINE_MS,
  SEND_INTERVAL_MS,
} from "@/server/modules/lifecycle-emails/config";
import type { ReadFlag } from "@/server/modules/lifecycle-emails/flag-reader";
import { recordResult } from "@/server/modules/lifecycle-emails/record-result";
import type { RunState } from "@/server/modules/lifecycle-emails/run-state";

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const sendLetter = async (
  { userId, kind, unfinished }: QueuedLetter,
  state: RunState,
  readFlag: ReadFlag
): Promise<void> => {
  const flag = await readFlag(userId);
  if (flag === "unknown") {
    return;
  }
  const claim = await claimLetter({
    userId,
    kind,
    unfinished,
    isFlagOn: flag === "on",
    isAppPageShown: state.isAppPageShown,
  });
  if (!claim) {
    return;
  }
  state.handled.add(userId);
  state.hasPriceLetter ||= kind !== "welcome" && kind !== "win_back";
  const result = await sendLifecycleEmail(claim.params);
  await recordResult(state, claim.send, unfinished?.errorCode ?? null, result);
  await pause(SEND_INTERVAL_MS);
};

/** Sends the queue one by one, until it ends, Resend refuses or time is up. */
export const sendLetters = async (
  queue: QueuedLetter[],
  state: RunState,
  readFlag: ReadFlag
): Promise<void> => {
  const deadline = state.startedAt.getTime() + RUN_DEADLINE_MS;
  for (const letter of queue) {
    if (state.isStopped || Date.now() >= deadline) {
      return;
    }
    if (state.handled.has(letter.userId)) {
      continue;
    }
    try {
      await sendLetter(letter, state, readFlag);
    } catch (error) {
      // One account's failure must not stop the others.
      state.failedCount += 1;
      console.error("[lifecycle-emails] letter failed", {
        userId: letter.userId,
        kind: letter.kind,
        ...describeErrorSafely(error),
      });
    }
  }
};
