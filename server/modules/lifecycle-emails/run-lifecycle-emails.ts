import type { EmailKind } from "@/server/db/schema";
import { isAppPageOnForEveryone } from "@/server/flags";
import { isEmailPricesOutdated } from "@/server/modules/email/lifecycle/prices";
import { alertOutdatedPrices } from "@/server/modules/lifecycle-emails/alerts";
import {
  buildQueue,
  expireUnfinished,
  findDueTips,
} from "@/server/modules/lifecycle-emails/build-queue";
import { CHOICE_DEADLINE_MS } from "@/server/modules/lifecycle-emails/config";
import { decideWelcomes } from "@/server/modules/lifecycle-emails/decide-welcome";
import { isDeliveryAllowed } from "@/server/modules/lifecycle-emails/delivery-mode";
import {
  countDueLetters,
  type DryRunSummary,
} from "@/server/modules/lifecycle-emails/dry-run";
import { createFlagReader } from "@/server/modules/lifecycle-emails/flag-reader";
import { startOfUtcDay } from "@/server/modules/lifecycle-emails/moscow-time";
import { refreshLowBalanceMarks } from "@/server/modules/lifecycle-emails/queries/low-balance";
import { hasQuotaRefusalSince } from "@/server/modules/lifecycle-emails/queries/sends";
import { giveUpSuspects } from "@/server/modules/lifecycle-emails/record-result";
import { withRunLock } from "@/server/modules/lifecycle-emails/run-lock";
import { createRunState } from "@/server/modules/lifecycle-emails/run-state";
import { sendLetters } from "@/server/modules/lifecycle-emails/send-letters";

export type LifecycleRunResult =
  | ({ mode: "dry_run"; failedCount: number } & DryRunSummary)
  | { mode: "busy"; failedCount: number }
  | {
      mode: "live";
      decided: number;
      sent: Partial<Record<EmailKind, number>>;
      failedCount: number;
    };

const runLive = async (): Promise<LifecycleRunResult> => {
  const now = new Date();
  const state = createRunState(now, await isAppPageOnForEveryone());
  const readFlag = createFlagReader();

  const decided = await decideWelcomes(readFlag);
  await refreshLowBalanceMarks(now);
  state.failedCount += await expireUnfinished(now);

  // Resend's daily quota comes back at midnight UTC: do not ask before.
  if (!(await hasQuotaRefusalSince(startOfUtcDay(now)))) {
    const { first, held } = await buildQueue(now);
    await sendLetters(first, state, readFlag);
    const choiceDeadline = now.getTime() + CHOICE_DEADLINE_MS;
    const tips = state.isStopped
      ? []
      : await findDueTips(now, readFlag, choiceDeadline);
    await sendLetters([...tips, ...held], state, readFlag);
    if (!state.isStopped && state.hasSent) {
      await giveUpSuspects(state);
    }
  }
  if (state.hasPriceLetter && isEmailPricesOutdated(now)) {
    alertOutdatedPrices();
  }

  return {
    mode: "live",
    decided,
    sent: state.sent,
    failedCount: state.failedCount,
  };
};

/** One cron run of GIPITI's letters. */
export const runLifecycleEmails = async (): Promise<LifecycleRunResult> => {
  const result: LifecycleRunResult = isDeliveryAllowed()
    ? ((await withRunLock(runLive)) ?? { mode: "busy", failedCount: 0 })
    : {
        mode: "dry_run",
        failedCount: 0,
        ...(await countDueLetters(new Date())),
      };
  console.log("[lifecycle-emails] run", JSON.stringify(result));

  return result;
};
