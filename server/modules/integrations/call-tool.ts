import type {
  IntegrationConnection,
  IntegrationTool,
} from "@/server/db/schema";
import {
  getIntegrationProvider,
  type IntegrationProviderId,
} from "@/server/modules/integrations/catalog";
import { logToolAnsweredError } from "@/server/modules/integrations/failure-log";
import {
  ACTION_TTL_MS,
  TARGET_LABELS_TIMEOUT_MS,
} from "@/server/modules/integrations/integration-config";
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
 * What the ids in a change name, asked of the service. Best effort: a failure
 * or a slow answer leaves the action without labels. Only an ended access is
 * passed on: the change could not be made with it either.
 */
const readTargetLabels = async ({
  connection,
  tool,
  toolArguments,
  abortSignal,
}: {
  connection: IntegrationConnection;
  tool: IntegrationTool;
  toolArguments: Record<string, unknown>;
  abortSignal?: AbortSignal;
}): Promise<Record<string, string> | null> => {
  const { describeTargets } = getIntegrationProvider(connection.provider);
  if (!describeTargets) {
    return null;
  }
  const timeout = AbortSignal.timeout(TARGET_LABELS_TIMEOUT_MS);
  const signal = abortSignal
    ? AbortSignal.any([abortSignal, timeout])
    : timeout;
  // The signal does not reach a token refresh, so the wait is bounded too.
  const expired = new Promise<never>((_resolve, reject) => {
    timeout.addEventListener("abort", () => reject(timeout.reason));
  });
  try {
    const labels = await Promise.race([
      describeTargets({
        toolName: tool.name,
        toolArguments,
        tools: connection.tools,
        read: (name, readArguments) =>
          runOnConnection(
            connection,
            { operation: "labels", toolName: name },
            signal,
            (target) => callMcpTool(target, name, readArguments)
          ),
      }),
      expired,
    ]);

    return Object.keys(labels).length > 0 ? labels : null;
  } catch (error) {
    if (error instanceof IntegrationError && error.code === "needs_reauth") {
      throw error;
    }
    console.warn("[integrations] targets were not described", {
      provider: connection.provider,
      connectionId: connection.id,
      errorName: error instanceof Error ? error.name : "unknown",
    });

    return null;
  }
};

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
    const targetLabels = await readTargetLabels({
      connection,
      tool,
      toolArguments,
      abortSignal,
    });
    const actionId = await insertAction({
      userId,
      chatId,
      connectionId: connection.id,
      provider,
      toolName,
      toolArguments,
      targetLabels,
      expiresAt: new Date(Date.now() + ACTION_TTL_MS),
    });

    return { kind: "awaiting_confirmation", actionId };
  }

  const answer = await runOnConnection(
    connection,
    { operation: "call", toolName },
    abortSignal,
    (target) => callMcpTool(target, toolName, toolArguments)
  );
  const result = toResultText(answer);
  if (result.isError) {
    logToolAnsweredError(connection, toolName);
  }

  return { kind: "result", result };
};
