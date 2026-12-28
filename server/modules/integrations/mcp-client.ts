import {
  type CallToolResult,
  createMCPClient,
  ElicitationRequestSchema,
} from "@ai-sdk/mcp";
import type { AuthorizationScheme } from "@/server/modules/integrations/catalog";
import { MCP_CALL_TIMEOUT_MS } from "@/server/modules/integrations/integration-config";
import {
  CHOICE_FIELD,
  describePromptShape,
  promptIdOf,
  readServicePrompt,
  type ServicePrompt,
} from "@/server/modules/integrations/service-prompt";
import type { RawToolDefinition } from "@/server/modules/integrations/tool-definitions";

const CLIENT_NAME = "gipiti";
const MAX_TOOL_PAGES = 10;

type McpClient = Awaited<ReturnType<typeof createMCPClient>>;

export type McpTarget = {
  serverUrl: string;
  scheme: AuthorizationScheme;
  accessToken: string;
  abortSignal?: AbortSignal;
};

/**
 * Opens one connection, runs `work` and closes it. A connection is not kept
 * between calls: a serverless function has nowhere to keep it.
 *
 * Nothing is retried. No capability is advertised unless the caller names it,
 * so a server cannot ask our model or the user for anything; the only one ever
 * named is the form a user's own decision can answer. A server's
 * `instructions` are never read.
 */
const withClient = async <T>(
  { serverUrl, scheme, accessToken, abortSignal }: McpTarget,
  work: (client: McpClient, signal: AbortSignal) => Promise<T>,
  capabilities?: Parameters<typeof createMCPClient>[0]["capabilities"]
): Promise<T> => {
  const timeout = AbortSignal.timeout(MCP_CALL_TIMEOUT_MS);
  const signal = abortSignal
    ? AbortSignal.any([abortSignal, timeout])
    : timeout;
  const client = await createMCPClient({
    clientName: CLIENT_NAME,
    maxRetries: 0,
    capabilities,
    initializationOptions: { signal },
    transport: {
      type: "http",
      url: serverUrl,
      headers: { Authorization: `${scheme} ${accessToken}` },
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

/** What the user picked, and the question they picked it for. */
export type PromptAnswer = { promptId: string; choice: string };

export type UserCallOutcome =
  | { kind: "result"; result: CallToolResult }
  /** Nothing was carried out: the service waits for an answer. */
  | { kind: "asks"; prompt: ServicePrompt };

/** Ends a call the service asked about, so that nothing more is sent. */
class ApprovalNeededError extends Error {
  constructor() {
    super("The service asks the user first");
    this.name = "ApprovalNeededError";
  }
}

/** Where a zod issue lies when it is the server's request that did not parse. */
const INPUT_REQUEST_PATHS = new Set(["params", "method", "inputRequests"]);

/**
 * Whether the library itself would not take the server's request for input: a
 * URL form, another method, a schema that is no object, or any request on the
 * older protocol. Nothing was carried out then. It has no code for this, so its
 * messages are read; a result that did come and did not parse is not this.
 */
const isRefusedInputRequest = (error: unknown): boolean => {
  if (!(error instanceof Error)) {
    return false;
  }
  if (
    error.message.startsWith("Unsupported input request") ||
    error.message.startsWith("Input-required results are not supported")
  ) {
    return true;
  }
  const { cause } = error;
  const issues: unknown =
    cause instanceof Error && "issues" in cause ? cause.issues : undefined;

  return (
    Array.isArray(issues) &&
    issues.some((issue: { path?: unknown[] }) =>
      INPUT_REQUEST_PATHS.has(String(issue.path?.[0]))
    )
  );
};

/** For the log: the library's reason, never the text of the question. */
const describeRefusal = (error: unknown): string => {
  const message = error instanceof Error ? error.message : "";
  if (message.startsWith("Unsupported input request")) {
    return "unsupported_request";
  }

  return message.startsWith("Input-required results are not supported")
    ? "older_protocol"
    : "invalid_schema";
};

/**
 * A change the user approved, to a server that may ask before making it. The
 * question is answered only with the user's own choice, once, and only if it is
 * the question they saw. Any other question ends the call unanswered.
 */
export const callMcpToolAsUser = (
  target: McpTarget,
  name: string,
  toolArguments: Record<string, unknown>,
  answer: PromptAnswer | null
): Promise<UserCallOutcome> =>
  withClient(
    target,
    async (client, signal) => {
      let asked: ServicePrompt | null = null;
      let hasAnswered = false;
      client.onElicitationRequest(ElicitationRequestSchema, ({ params }) => {
        const prompt = readServicePrompt(params);
        if (
          answer &&
          !hasAnswered &&
          prompt.kind === "choice" &&
          promptIdOf(prompt) === answer.promptId &&
          prompt.choices.some(({ value }) => value === answer.choice)
        ) {
          hasAnswered = true;

          return {
            action: "accept",
            content: { [CHOICE_FIELD]: answer.choice },
          };
        }
        if (prompt.kind === "unsupported") {
          console.warn("[integrations] question not understood", {
            fields: describePromptShape(params),
          });
        }
        asked = prompt;
        throw new ApprovalNeededError();
      });

      try {
        const result = await client.callTool({
          name,
          arguments: toolArguments,
          options: { signal },
        });

        return asked && "isError" in result && result.isError
          ? { kind: "asks", prompt: asked }
          : { kind: "result", result };
      } catch (error) {
        if (asked) {
          return { kind: "asks", prompt: asked };
        }
        if (isRefusedInputRequest(error)) {
          console.warn("[integrations] question refused by the client", {
            reason: describeRefusal(error),
          });

          return { kind: "asks", prompt: { kind: "unsupported" } };
        }
        throw error;
      }
    },
    { elicitation: { form: {} } }
  );
