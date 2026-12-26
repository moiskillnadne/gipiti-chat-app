import { isMemoryEnabledForUser } from "@/server/http/is-memory-enabled";
import type { TurnBalanceMode } from "@/server/modules/billing/turn-balance";
import {
  type AnswerMemory,
  loadAnswerMemory,
} from "@/server/modules/memory/load-answer-memory";

/**
 * The memory of one turn, or null: only a text turn of an account with the flag
 * on has one. `projectId` resolves to the project the chat belongs to, once it
 * is accepted as the caller's; a project picked for one turn is not one. Never
 * rejects.
 */
export const loadTurnMemory = async ({
  mode,
  userId,
  chatId,
  projectId,
}: {
  mode: TurnBalanceMode;
  userId: string;
  chatId: string;
  projectId: Promise<string | null>;
}): Promise<AnswerMemory | null> => {
  // Handled from the start: a turn may end up never awaiting it.
  const settledProject = projectId.then(
    (id) => ({ id }),
    () => null
  );
  try {
    if (mode !== "text" || !(await isMemoryEnabledForUser(userId))) {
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
