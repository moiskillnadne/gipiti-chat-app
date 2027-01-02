import type { EmailKind } from "@/server/db/schema";
import { buildQueue } from "@/server/modules/lifecycle-emails/build-queue";
import { UNDECIDED_BATCH_SIZE } from "@/server/modules/lifecycle-emails/config";
import { createFlagReader } from "@/server/modules/lifecycle-emails/flag-reader";
import { findUndecidedAccounts } from "@/server/modules/lifecycle-emails/queries/accounts";

export type DryRunSummary = {
  undecided: number;
  due: Partial<Record<EmailKind, number>>;
};

/** What a run would do here, as counts. Writes nothing, calls nobody. */
export const countDueLetters = async (now: Date): Promise<DryRunSummary> => {
  const undecided = await findUndecidedAccounts(UNDECIDED_BATCH_SIZE);
  const due: Partial<Record<EmailKind, number>> = {};
  for (const { kind } of await buildQueue(now, createFlagReader())) {
    due[kind] = (due[kind] ?? 0) + 1;
  }

  return { undecided: undecided.length, due };
};
