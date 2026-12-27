import { getProposedActionId } from "@/lib/messages/integration-data";
import type { ChatMessage } from "@/lib/types";
import type { IntegrationAction } from "@/server/db/schema";
import { addActionOutcomes } from "@/server/modules/integrations/action-outcomes";
import { listActionsOfUser } from "@/server/modules/integrations/queries/actions";

/**
 * Reads the changes the chat proposed and adds what became of them
 * (`action-outcomes.ts`). Never rejects: without the outcomes the turn still
 * runs.
 */
export const applyActionOutcomes = async (
  messages: ChatMessage[],
  userId: string
): Promise<ChatMessage[]> => {
  const actionIds = messages.flatMap((message) =>
    message.parts.map(getProposedActionId).filter((id) => id !== null)
  );
  if (actionIds.length === 0) {
    return messages;
  }

  let actions: Map<string, IntegrationAction>;
  try {
    const rows = await listActionsOfUser(userId, [...new Set(actionIds)]);
    actions = new Map(rows.map((row) => [row.id, row]));
  } catch (error) {
    console.error("[integrations] could not read the actions of a chat", error);

    return messages;
  }

  return addActionOutcomes(messages, actions);
};
