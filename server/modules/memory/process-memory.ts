import {
  type ClaimedMemory,
  releaseMemory,
} from "@/server/modules/memory/claim-memories";
import { describeError, logPass } from "@/server/modules/memory/log-pass";
import { FLAG_OFF_DELAY_MS } from "@/server/modules/memory/memory-config";
import { scopeNameOf } from "@/server/modules/memory/memory-of-chat";
import {
  type DueChat,
  type PassDeps,
  processChat,
} from "@/server/modules/memory/process-chat";
import {
  clearDueChats,
  listDueChats,
  postponeDueChats,
} from "@/server/modules/memory/queries/chat-memory-states";
import { getMemoryById } from "@/server/modules/memory/queries/memories";

export type Deadlines = {
  /** No chat is started after this moment (ms). */
  startBefore: number;
  /** Aborts a model call that would outlive the function. */
  abortSignal: AbortSignal;
};

/**
 * One pass over one claimed memory: its due chats one after another, the facts
 * read again for each. The lease is given back at the end, also after an
 * error.
 */
export const processMemory = async (
  claim: ClaimedMemory,
  { startBefore, abortSignal }: Deadlines,
  deps: PassDeps
): Promise<void> => {
  const startedAt = Date.now();
  try {
    const report = (outcome: "flag_off" | "disabled"): void => {
      logPass({
        scope: scopeNameOf(claim),
        memoryId: claim.id,
        chatId: null,
        outcome,
        durationMs: Date.now() - startedAt,
      });
    };
    // The flags SDK answers its default when it fails, so "off" may only mean
    // unreadable: nothing is thrown away.
    if (!(await deps.isEnabledForUser(claim.userId))) {
      const now = new Date();
      await postponeDueChats(
        claim.id,
        now,
        new Date(now.getTime() + FLAG_OFF_DELAY_MS)
      );
      report("flag_off");
      return;
    }
    const memory = await getMemoryById(claim.id);
    if (!memory?.isEnabled) {
      await clearDueChats(claim.id, new Date());
      report("disabled");
      return;
    }

    for (const state of await listDueChats(claim.id, new Date())) {
      if (Date.now() >= startBefore || abortSignal.aborted) {
        return;
      }
      await processChat({ claim, state: state as DueChat, abortSignal }, deps);
    }
  } catch (error) {
    console.error(
      "[memory] pass failed",
      JSON.stringify({ memoryId: claim.id, ...describeError(error) })
    );
  } finally {
    try {
      await releaseMemory(claim);
    } catch (error) {
      // The lease expires by itself.
      console.error(
        "[memory] release failed",
        JSON.stringify({ memoryId: claim.id, ...describeError(error) })
      );
    }
  }
};
