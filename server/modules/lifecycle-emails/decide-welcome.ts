import { UNDECIDED_BATCH_SIZE } from "@/server/modules/lifecycle-emails/config";
import type { ReadFlag } from "@/server/modules/lifecycle-emails/flag-reader";
import {
  findUndecidedAccounts,
  insertEmailState,
} from "@/server/modules/lifecycle-emails/queries/accounts";

/**
 * Notes for each newly confirmed account whether its series starts. With the
 * flag unreadable nothing is written, and the next run asks again. Returns how
 * many accounts were decided about.
 */
export const decideWelcomes = async (readFlag: ReadFlag): Promise<number> => {
  let decided = 0;
  for (const { userId, isWithheld } of await findUndecidedAccounts(
    UNDECIDED_BATCH_SIZE
  )) {
    const state = await readFlag(userId);
    if (state === "unknown") {
      break;
    }
    const startsSeries = state === "on" && !isWithheld;
    if (await insertEmailState(userId, startsSeries ? new Date() : null)) {
      decided += 1;
    }
  }

  return decided;
};
