import type { IntegrationTool } from "@/server/db/schema";
import type { IntegrationProvider } from "@/server/modules/integrations/catalog";

const MAX_TOOL_NAME_CHARS = 128;
const MAX_DESCRIPTION_CHARS = 1500;
const MAX_SCHEMA_CHARS = 8000;
const MAX_TOOLS_PER_CONNECTION = 300;

/**
 * Characters a reader does not see but a model does: controls (except line
 * breaks and tabs) and format characters, which include text direction marks
 * and the "tag" block used to hide instructions.
 */
const INVISIBLE_PATTERN = /\p{Cf}|(?![\n\t])\p{Cc}/gu;

/** Names of the calls that only read, when the server does not say. */
const READ_NAME_PATTERN =
  /^(?:get|list|search|find|read|query|retrieve|describe|suggest_time)/i;

/** A definition as `tools/list` returns it, reduced to what is used. */
export type RawToolDefinition = {
  name: string;
  description?: string;
  inputSchema?: unknown;
  annotations?: { readOnlyHint?: boolean };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const cleanDeep = (value: unknown): unknown => {
  if (typeof value === "string") {
    return value.replace(INVISIBLE_PATTERN, "");
  }
  if (Array.isArray(value)) {
    return value.map(cleanDeep);
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key.replace(INVISIBLE_PATTERN, ""),
        cleanDeep(entry),
      ])
    );
  }

  return value;
};

/**
 * Whether a call changes something and so waits for the user. The hint is the
 * vendor's own (every server here is official). Without one, only a name that
 * plainly reads is let through: anything unknown asks.
 */
const isWriteTool = ({ name, annotations }: RawToolDefinition): boolean =>
  annotations?.readOnlyHint === undefined
    ? !READ_NAME_PATTERN.test(name)
    : !annotations.readOnlyHint;

const toIntegrationTool = (raw: RawToolDefinition): IntegrationTool | null => {
  const inputSchema = cleanDeep(raw.inputSchema ?? { type: "object" });
  if (
    raw.name.length > MAX_TOOL_NAME_CHARS ||
    !isRecord(inputSchema) ||
    JSON.stringify(inputSchema).length > MAX_SCHEMA_CHARS
  ) {
    return null;
  }

  return {
    name: raw.name,
    description: String(cleanDeep(raw.description ?? "")).slice(
      0,
      MAX_DESCRIPTION_CHARS
    ),
    inputSchema,
    isWrite: isWriteTool(raw),
  };
};

/** The tools of a server as we store and offer them. */
export const toIntegrationTools = (
  provider: IntegrationProvider,
  definitions: readonly RawToolDefinition[]
): IntegrationTool[] => {
  const tools: IntegrationTool[] = [];
  for (const definition of definitions) {
    if (provider.isToolHidden?.(definition.name)) {
      continue;
    }
    const tool = toIntegrationTool(definition);
    if (tool) {
      tools.push(tool);
    } else {
      console.warn("[integrations] tool left out", {
        provider: provider.id,
        toolNameLength: definition.name.length,
      });
    }
  }

  return tools.slice(0, MAX_TOOLS_PER_CONNECTION);
};

/** The required arguments a call does not have. */
export const listMissingArguments = (
  tool: IntegrationTool,
  toolArguments: Record<string, unknown>
): string[] => {
  const { required } = tool.inputSchema;

  return Array.isArray(required)
    ? required.filter(
        (name): name is string =>
          typeof name === "string" && toolArguments[name] === undefined
      )
    : [];
};
