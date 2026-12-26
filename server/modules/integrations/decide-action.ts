import type { IntegrationAction } from "@/server/db/schema";
import { MAX_ACTION_SUMMARY_CHARS } from "@/server/modules/integrations/integration-config";
import {
  IntegrationError,
  toIntegrationError,
} from "@/server/modules/integrations/integration-error";
import { callMcpTool } from "@/server/modules/integrations/mcp-client";
import {
  decideAction,
  finishAction,
  getActionOfUser,
} from "@/server/modules/integrations/queries/actions";
import { getConnectionOfUser } from "@/server/modules/integrations/queries/connections";
import { runOnConnection } from "@/server/modules/integrations/run-on-connection";
import {
  cutText,
  toResultText,
} from "@/server/modules/integrations/tool-result";

export type ActionDecision = "approve" | "deny";

/** Runs an approved change once, with the arguments the user saw. */
const runAction = async (action: IntegrationAction): Promise<void> => {
  try {
    const connection = await getConnectionOfUser(
      action.userId,
      action.provider
    );
    // Null, or another row: the service was disconnected or connected anew.
    if (!connection || connection.id !== action.connectionId) {
      throw new IntegrationError("not_connected");
    }
    const answer = await runOnConnection(connection, undefined, (target) =>
      callMcpTool(target, action.toolName, action.toolArguments)
    );
    const { isError, text } = toResultText(answer);
    await finishAction(
      action.id,
      isError ? "failed" : "succeeded",
      cutText(text, MAX_ACTION_SUMMARY_CHARS)
    );
  } catch (error) {
    const { code } = toIntegrationError(error);
    // After a timeout or a lost connection the change may have been made.
    const isUnknown = code === "timeout" || code === "unavailable";
    await finishAction(action.id, isUnknown ? "unknown" : "failed", null);
  }
};

/**
 * The user's answer to a proposed change. Returns the action as it is after
 * it, or null when the user has no such action. An action that was already
 * decided or has expired is returned unchanged: nothing runs twice.
 */
export const decideIntegrationAction = async ({
  userId,
  actionId,
  decision,
}: {
  userId: string;
  actionId: string;
  decision: ActionDecision;
}): Promise<IntegrationAction | null> => {
  const decided = await decideAction({
    userId,
    actionId,
    status: decision === "approve" ? "running" : "denied",
  });
  if (decided && decision === "approve") {
    await runAction(decided);
  }

  return await getActionOfUser(userId, actionId);
};
