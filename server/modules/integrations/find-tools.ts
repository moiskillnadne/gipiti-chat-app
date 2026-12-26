import type {
  IntegrationConnection,
  IntegrationTool,
} from "@/server/db/schema";
import {
  getIntegrationProvider,
  type IntegrationProviderId,
} from "@/server/modules/integrations/catalog";
import { TOOL_LIST_TTL_MS } from "@/server/modules/integrations/integration-config";
import { IntegrationError } from "@/server/modules/integrations/integration-error";
import { listMcpTools } from "@/server/modules/integrations/mcp-client";
import {
  getConnectionOfUser,
  saveTools,
} from "@/server/modules/integrations/queries/connections";
import { rankTools } from "@/server/modules/integrations/rank-tools";
import { runOnConnection } from "@/server/modules/integrations/run-on-connection";
import { toIntegrationTools } from "@/server/modules/integrations/tool-definitions";

const MAX_FOUND_TOOLS = 6;
const MAX_FOUND_CHARS = 14_000;

const isListStale = ({ toolsReadAt }: IntegrationConnection): boolean =>
  toolsReadAt === null || toolsReadAt.getTime() < Date.now() - TOOL_LIST_TTL_MS;

/** The connection's tools, read again once a day: vendors change them. */
const loadTools = async (
  connection: IntegrationConnection,
  abortSignal?: AbortSignal
): Promise<IntegrationTool[]> => {
  if (!isListStale(connection)) {
    return connection.tools;
  }
  try {
    const tools = toIntegrationTools(
      getIntegrationProvider(connection.provider),
      await runOnConnection(connection, abortSignal, listMcpTools)
    );
    await saveTools(connection.id, tools);

    return tools;
  } catch (error) {
    const mustReconnect =
      error instanceof IntegrationError && error.code === "needs_reauth";
    if (
      mustReconnect ||
      abortSignal?.aborted ||
      connection.tools.length === 0
    ) {
      throw error;
    }

    return connection.tools;
  }
};

export type FoundTools = {
  tools: (Pick<IntegrationTool, "name" | "description" | "inputSchema"> & {
    needsConfirmation: boolean;
  })[];
  /** Names only, so the model can ask for one of them next. */
  otherTools: string[];
};

/** The tools of one service that fit the query, with what they take. */
export const findTools = async ({
  userId,
  provider,
  query,
  abortSignal,
}: {
  userId: string;
  provider: IntegrationProviderId;
  query: string;
  abortSignal?: AbortSignal;
}): Promise<FoundTools> => {
  const connection = await getConnectionOfUser(userId, provider);
  if (!connection) {
    throw new IntegrationError("not_connected");
  }
  if (connection.status === "needs_reauth") {
    throw new IntegrationError("needs_reauth");
  }

  const ranked = rankTools(await loadTools(connection, abortSignal), query);
  const tools: FoundTools["tools"] = [];
  let chars = 0;
  for (const tool of ranked.slice(0, MAX_FOUND_TOOLS)) {
    const { name, description, inputSchema, isWrite } = tool;
    chars += JSON.stringify(inputSchema).length + description.length;
    if (tools.length > 0 && chars > MAX_FOUND_CHARS) {
      break;
    }
    tools.push({ name, description, inputSchema, needsConfirmation: isWrite });
  }

  return {
    tools,
    otherTools: ranked.slice(tools.length).map(({ name }) => name),
  };
};
