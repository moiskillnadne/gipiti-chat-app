import { isMemoryEnabledForUser } from "@/server/http/is-memory-enabled";
import type { TurnBalanceMode } from "@/server/modules/billing/turn-balance";
import {
  type AnswerMemory,
  loadAnswerMemory,
} from "@/server/modules/memory/load-answer-memory";

/** The longest a turn waits for its memory, the flag read included. */
export const TURN_MEMORY_DEADLINE_MS = 1500;

type TurnMemoryRequest = {
  mode: TurnBalanceMode;
  userId: string;
  chatId: string;
  projectId: Promise<string | null>;
};

const readTurnMemory = async (
  { mode, userId, chatId, projectId }: TurnMemoryRequest,
  onFlagRead: () => void
): Promise<AnswerMemory | null> => {
  // Handled from the start: a turn may end up never awaiting it.
  const settledProject = projectId.then(
    (id) => ({ id }),
    () => null
  );
  try {
    if (mode !== "text") {
      return null;
    }
    const isEnabled = await isMemoryEnabledForUser(userId);
    onFlagRead();
    if (!isEnabled) {
      return null;
    }
    const project = await settledProject;
    // The project could not be read: the turn fails on that by itself.
    return project
      ? await loadAnswerMemory({ userId, chatId, projectId: project.id })
      : null;
  } catch {
    return null;
  }
};

/**
 * The memory of one turn, or null: only a text turn of an account with the flag
 * on has one. `projectId` resolves to the project the chat belongs to, once it
 * is accepted as the caller's; a project picked for one turn is not one. Null
 * after `TURN_MEMORY_DEADLINE_MS`, and what arrives later is ignored. Never
 * rejects.
 */
export const loadTurnMemory = async (
  request: TurnMemoryRequest
): Promise<AnswerMemory | null> => {
  let isFlagPending = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      console.warn("[memory] answer", { code: "deadline", isFlagPending });
      resolve(null);
    }, TURN_MEMORY_DEADLINE_MS);
  });

  try {
    return await Promise.race([
      readTurnMemory(request, () => {
        isFlagPending = false;
      }),
      deadline,
    ]);
  } finally {
    clearTimeout(timer);
  }
};
