import type {
  IntegrationConnection,
  IntegrationTool,
} from "@/server/db/schema";
import {
  getIntegrationProvider,
  type IntegrationProviderId,
} from "@/server/modules/integrations/catalog";
import {
  MAX_FOUND_CHARS,
  TOOL_LIST_TTL_MS,
} from "@/server/modules/integrations/integration-config";
import { IntegrationError } from "@/server/modules/integrations/integration-error";
import { listMcpTools } from "@/server/modules/integrations/mcp-client";
import {
  getConnectionOfUser,
  saveTools,
} from "@/server/modules/integrations/queries/connections";
import { rankTools } from "@/server/modules/integrations/rank-tools";
import { runOnConnection } from "@/server/modules/integrations/run-on-connection";
import {
  TOOL_RULES_VERSION,
  toIntegrationTools,
} from "@/server/modules/integrations/tool-definitions";

const MAX_FOUND_TOOLS = 6;

const isListStale = ({
  toolsReadAt,
  toolsRulesVersion,
}: IntegrationConnection): boolean =>
  toolsRulesVersion !== TOOL_RULES_VERSION ||
  toolsReadAt === null ||
  toolsReadAt.getTime() < Date.now() - TOOL_LIST_TTL_MS;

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
      await runOnConnection(
        connection,
        { operation: "list" },
        abortSignal,
        listMcpTools
      )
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

/**
 * The first tool always goes in, however large. A later one that does not fit
 * is skipped, so that smaller ones after it still go.
 */
export const selectFoundTools = (
  ranked: readonly IntegrationTool[]
): IntegrationTool[] => {
  const selected: IntegrationTool[] = [];
  let chars = 0;
  for (const tool of ranked.slice(0, MAX_FOUND_TOOLS)) {
    const size =
      JSON.stringify(tool.inputSchema).length + tool.description.length;
    if (selected.length === 0 || chars + size <= MAX_FOUND_CHARS) {
      selected.push(tool);
      chars += size;
    }
  }

  return selected;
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

  const ranked = rankTools(
    await loadTools(connection, abortSignal),
    query,
    getIntegrationProvider(provider).searchWords
  );
  const selected = selectFoundTools(ranked);

  return {
    tools: selected.map(({ name, description, inputSchema, isWrite }) => ({
      name,
      description,
      inputSchema,
      needsConfirmation: isWrite,
    })),
    otherTools: ranked
      .filter((tool) => !selected.includes(tool))
      .map(({ name }) => name),
  };
};
