import type { IntegrationProviderId } from "@/server/modules/integrations/catalog";
import { ACTION_TTL_MS } from "@/server/modules/integrations/integration-config";
import { IntegrationError } from "@/server/modules/integrations/integration-error";
import { callMcpTool } from "@/server/modules/integrations/mcp-client";
import { insertAction } from "@/server/modules/integrations/queries/actions";
import { getConnectionOfUser } from "@/server/modules/integrations/queries/connections";
import { runOnConnection } from "@/server/modules/integrations/run-on-connection";
import { listMissingArguments } from "@/server/modules/integrations/tool-definitions";
import {
  type ToolResultText,
  toResultText,
} from "@/server/modules/integrations/tool-result";

export type CallToolResult =
  | { kind: "result"; result: ToolResultText }
  /** Nothing was sent: the change waits for the user. */
  | { kind: "awaiting_confirmation"; actionId: string }
  | { kind: "unknown_tool" }
  | { kind: "missing_arguments"; names: string[] };

/**
 * One call the model asked for. A read runs now. A write is only stored, with
 * its arguments, and runs when the user approves it (`decide-action.ts`).
 */
export const callIntegrationTool = async ({
  userId,
  chatId,
  provider,
  toolName,
  toolArguments,
  abortSignal,
}: {
  userId: string;
  chatId: string;
  provider: IntegrationProviderId;
  toolName: string;
  toolArguments: Record<string, unknown>;
  abortSignal?: AbortSignal;
}): Promise<CallToolResult> => {
  const connection = await getConnectionOfUser(userId, provider);
  if (!connection) {
    throw new IntegrationError("not_connected");
  }
  if (connection.status === "needs_reauth") {
    throw new IntegrationError("needs_reauth");
  }

  // Only a tool from the stored list: that is where its class comes from.
  const tool = connection.tools.find(({ name }) => name === toolName);
  if (!tool) {
    return { kind: "unknown_tool" };
  }
  const missingNames = listMissingArguments(tool, toolArguments);
  if (missingNames.length > 0) {
    return { kind: "missing_arguments", names: missingNames };
  }

  if (tool.isWrite) {
    const actionId = await insertAction({
      userId,
      chatId,
      connectionId: connection.id,
      provider,
      toolName,
      toolArguments,
      expiresAt: new Date(Date.now() + ACTION_TTL_MS),
    });

    return { kind: "awaiting_confirmation", actionId };
  }

  const answer = await runOnConnection(connection, abortSignal, (target) =>
    callMcpTool(target, toolName, toolArguments)
  );

  return { kind: "result", result: toResultText(answer) };
};
