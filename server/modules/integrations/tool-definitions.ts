import type { IntegrationTool } from "@/server/db/schema";
import type { IntegrationProvider } from "@/server/modules/integrations/catalog";

/**
 * Stored with every list of tools. Raise it when a rule of this file changes:
 * a list made by other rules is then read again.
 *
 * 3: Yandex Disk's `create_file` is hidden, so stored lists must lose it now.
 */
export const TOOL_RULES_VERSION = 3;

const MAX_TOOL_NAME_CHARS = 128;
const MAX_DESCRIPTION_CHARS = 6000;
/** Linear's tools that change issues and projects take 10 to 20 thousand. */
const MAX_SCHEMA_CHARS = 40_000;
/** A vendor's public tool name, cut for the log. */
const MAX_LOGGED_NAME_CHARS = 64;
const MAX_TOOLS_PER_CONNECTION = 300;

/**
 * Characters a reader does not see but a model does: controls (except line
 * breaks and tabs) and format characters, which include text direction marks
 * and the "tag" block used to hide instructions.
 */
export const INVISIBLE_PATTERN = /\p{Cf}|(?![\n\t])\p{Cc}/gu;

/**
 * Names of the calls that only read, when the server does not say: the first
 * word of the name, whole ("listen" is not "list").
 */
const READ_NAME_PATTERN =
  /^(?:get|list|search|find|read|query|retrieve|describe|suggest time)(?: |$)/;

/** A word that makes a call a change, wherever it stands in the name. */
const CHANGE_WORDS: ReadonlySet<string> = new Set(
  "add apply archive assign cancel clear create delete destroy edit grant insert invite mark merge move patch publish purge remove rename replace restore revoke save send set share unarchive unpublish untrash update upload upsert write".split(
    " "
  )
);
const CAMEL_BOUNDARY_PATTERN = /([a-z0-9])([A-Z])|([A-Z])([A-Z][a-z])/g;
const NAME_SPLIT_PATTERN = /[^a-z0-9]+/;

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

/** Keywords whose value maps names (not keywords) to schemas. */
const SCHEMA_MAP_KEYWORDS = new Set([
  "properties",
  "patternProperties",
  "dependentSchemas",
  "$defs",
  "definitions",
]);

/** Keywords whose value is data: it is kept as it is. */
const DATA_KEYWORDS = new Set([
  "const",
  "default",
  "enum",
  "examples",
  "required",
]);

/** A keyword that says nothing the model needs; the service validates anyway. */
const isNoise = (
  keyword: string,
  value: unknown,
  schema: Record<string, unknown>
): boolean =>
  keyword === "$schema" ||
  (keyword === "pattern" &&
    typeof value === "string" &&
    typeof schema.format === "string") ||
  (keyword === "maximum" && value === Number.MAX_SAFE_INTEGER) ||
  (keyword === "minimum" && value === Number.MIN_SAFE_INTEGER);

/**
 * Makes a JSON schema smaller without losing its meaning. Only keywords are
 * dropped: a property that is itself named `pattern` or `maximum` stays.
 */
const compactSchema = (schema: unknown): unknown => {
  if (Array.isArray(schema)) {
    return schema.map(compactSchema);
  }
  if (!isRecord(schema)) {
    return schema;
  }

  return Object.fromEntries(
    Object.entries(schema)
      .filter(([keyword, value]) => !isNoise(keyword, value, schema))
      .map(([keyword, value]) => {
        if (DATA_KEYWORDS.has(keyword)) {
          return [keyword, value];
        }
        if (SCHEMA_MAP_KEYWORDS.has(keyword) && isRecord(value)) {
          return [
            keyword,
            Object.fromEntries(
              Object.entries(value).map(([name, entry]) => [
                name,
                compactSchema(entry),
              ])
            ),
          ];
        }

        return [keyword, compactSchema(value)];
      })
  );
};

/** Whether a name says, and says only, that the call reads. */
const isReadName = (name: string): boolean => {
  const words = name
    .replace(CAMEL_BOUNDARY_PATTERN, "$1$3 $2$4")
    .toLowerCase()
    .split(NAME_SPLIT_PATTERN);

  return (
    READ_NAME_PATTERN.test(words.join(" ")) &&
    !words.some((word) => CHANGE_WORDS.has(word))
  );
};

/**
 * Whether a call changes something and so waits for the user. The hint is the
 * vendor's own (every server here is official). Without one, only a name that
 * plainly reads is let through: anything unknown asks.
 */
const isWriteTool = (
  { name, annotations }: RawToolDefinition,
  namespace: string | undefined
): boolean => {
  if (annotations?.readOnlyHint !== undefined) {
    return !annotations.readOnlyHint;
  }

  return !isReadName(
    namespace && name.startsWith(namespace)
      ? name.slice(namespace.length)
      : name
  );
};

const toIntegrationTool = (
  raw: RawToolDefinition,
  namespace: string | undefined
): IntegrationTool | null => {
  const inputSchema = compactSchema(
    cleanDeep(raw.inputSchema ?? { type: "object" })
  );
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
    isWrite: isWriteTool(raw, namespace),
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
    const tool = toIntegrationTool(definition, provider.toolNamespace);
    if (tool) {
      tools.push(tool);
    } else {
      console.warn("[integrations] tool left out", {
        provider: provider.id,
        toolName: String(cleanDeep(definition.name)).slice(
          0,
          MAX_LOGGED_NAME_CHARS
        ),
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
