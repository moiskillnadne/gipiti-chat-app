import { type CallToolResult, createMCPClient } from "@ai-sdk/mcp";
import { MCP_CALL_TIMEOUT_MS } from "@/server/modules/integrations/integration-config";
import type { RawToolDefinition } from "@/server/modules/integrations/tool-definitions";

const CLIENT_NAME = "gipiti";
const MAX_TOOL_PAGES = 10;

type McpClient = Awaited<ReturnType<typeof createMCPClient>>;

export type McpTarget = {
  serverUrl: string;
  accessToken: string;
  abortSignal?: AbortSignal;
};

/**
 * Opens one connection, runs `work` and closes it. A connection is not kept
 * between calls: a serverless function has nowhere to keep it.
 *
 * Nothing is retried. No capability is advertised, so a server cannot ask our
 * model or the user for anything, and its `instructions` are never read.
 */
const withClient = async <T>(
  { serverUrl, accessToken, abortSignal }: McpTarget,
  work: (client: McpClient, signal: AbortSignal) => Promise<T>
): Promise<T> => {
  const timeout = AbortSignal.timeout(MCP_CALL_TIMEOUT_MS);
  const signal = abortSignal
    ? AbortSignal.any([abortSignal, timeout])
    : timeout;
  const client = await createMCPClient({
    clientName: CLIENT_NAME,
    maxRetries: 0,
    initializationOptions: { signal },
    transport: {
      type: "http",
      url: serverUrl,
      headers: { Authorization: `Bearer ${accessToken}` },
      redirect: "error",
    },
    onUncaughtError: (error) => {
      console.warn("[integrations] MCP connection error", {
        errorName: error instanceof Error ? error.name : "unknown",
      });
    },
  });

  try {
    return await work(client, signal);
  } finally {
    // The answer is already here; a failed goodbye must not lose it.
    client.close().catch((error: unknown) => {
      console.warn("[integrations] MCP connection did not close", {
        errorName: error instanceof Error ? error.name : "unknown",
      });
    });
  }
};

export const listMcpTools = (target: McpTarget): Promise<RawToolDefinition[]> =>
  withClient(target, async (client, signal) => {
    const definitions: RawToolDefinition[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_TOOL_PAGES; page++) {
      const answer = await client.listTools({
        params: cursor ? { cursor } : undefined,
        options: { signal },
      });
      definitions.push(...answer.tools);
      cursor = answer.nextCursor;
      if (!cursor) {
        break;
      }
    }

    return definitions;
  });

export const callMcpTool = (
  target: McpTarget,
  name: string,
  toolArguments: Record<string, unknown>
): Promise<CallToolResult> =>
  withClient(target, (client, signal) =>
    client.callTool({ name, arguments: toolArguments, options: { signal } })
  );
