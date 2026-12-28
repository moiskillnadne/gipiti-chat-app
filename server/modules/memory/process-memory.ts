import {
  type ClaimedMemory,
  releaseMemory,
} from "@/server/modules/memory/claim-memories";
import { describeError, logPass } from "@/server/modules/memory/log-pass";
import { scopeNameOf } from "@/server/modules/memory/memory-of-chat";
import {
  type DueChat,
  type PassDeps,
  processChat,
} from "@/server/modules/memory/process-chat";
import {
  clearDueChats,
  listDueChats,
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
    const memory = await getMemoryById(claim.id);
    if (!memory?.isEnabled) {
      await clearDueChats(claim.id, new Date());
      logPass({
        scope: scopeNameOf(claim),
        memoryId: claim.id,
        chatId: null,
        outcome: "disabled",
        durationMs: Date.now() - startedAt,
      });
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
