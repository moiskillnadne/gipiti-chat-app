import { getProposedActionId } from "@/lib/messages/integration-data";
import type { ChatMessage } from "@/lib/types";
import type { IntegrationAction } from "@/server/db/schema";
import {
  type ActionState,
  resolveActionState,
} from "@/server/modules/integrations/action-view";
import { listActionsOfUser } from "@/server/modules/integrations/queries/actions";

const OUTCOME_NOTES: Record<ActionState, string> = {
  pending: "Still waiting for the user's answer in the card.",
  running: "The user approved it; it is being done now.",
  succeeded: "The user approved it and it was done.",
  failed: "The user approved it, but the service did not do it.",
  denied: "The user declined it. It was not done.",
  expired: "The user did not answer in time. It was not done.",
  unknown:
    "The user approved it, but it is not known whether it was done. Check in the service before proposing it again.",
};

type Part = ChatMessage["parts"][number];

/**
 * Tells the model what became of the changes it proposed: the stored answer of
 * the call says "awaiting confirmation" for ever, because the user decides
 * after the turn is over. Only what the model reads is changed, not what is
 * stored. Never rejects: without the outcomes the turn still runs.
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

  const withOutcome = (part: Part): Part => {
    const actionId = getProposedActionId(part);
    const action = actionId ? actions.get(actionId) : undefined;
    if (
      !action ||
      part.type !== "tool-callIntegrationTool" ||
      part.state !== "output-available"
    ) {
      return part;
    }
    const state = resolveActionState(action);
    // Unchanged while nothing happened, so the prompt cache still fits.
    if (state === "pending") {
      return part;
    }

    return {
      ...part,
      output: {
        result: [OUTCOME_NOTES[state], action.resultSummary]
          .filter(Boolean)
          .join("\n"),
      },
    };
  };

  return messages.map((message) =>
    message.parts.some((part) => getProposedActionId(part) !== null)
      ? { ...message, parts: message.parts.map(withOutcome) }
      : message
  );
};
