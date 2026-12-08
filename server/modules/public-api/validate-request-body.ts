/**
 * What the paid routes refuse before anything is priced or sent: inputs that
 * point at something the gateway would fetch or bill outside the request's
 * own bytes, and a short deny-list of tools the provider runs for a fee the
 * gateway does not report or with shared state. Each refusal names the field
 * and tells the client what to send instead.
 */
import type { RequestShape } from "@/server/modules/public-api/estimate-cost";

export type InvalidRequestField = {
  param: string;
  message: string;
  /** The type of a refused hosted tool, for the log; a plain identifier. */
  toolType?: string;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isPresent = (value: unknown): boolean =>
  value !== undefined && value !== null;

const sendInline = (what: string): string =>
  `${what} не поддерживается: передайте содержимое прямо в запросе. / ${what} is not supported yet: send the content inline in the request.`;

const FILES_MESSAGE =
  "Файлы пока не поддерживаются: передайте текст прямо в запросе. / Files are not supported yet: send the text inline.";

/** Content part types that carry a file. */
const FILE_PART_TYPES = new Set(["file", "input_file"]);

/** Top-level fields that hold the conversation's content parts. */
const CONTENT_FIELDS = ["messages", "input"] as const;

/** A `data:` URL whose media type is not an image. */
const NON_IMAGE_DATA_URL_PATTERN = /^data:(?!image\/)/i;
const IMAGE_PART_TYPES = new Set(["image_url", "input_image"]);

/** The URL of an image part, whether `image_url` is a string or `{ url }`. */
const readImagePartUrl = (part: Record<string, unknown>): string | null => {
  const { image_url: imageUrl } = part;
  if (typeof imageUrl === "string") {
    return imageUrl;
  }

  return isRecord(imageUrl) && typeof imageUrl.url === "string"
    ? imageUrl.url
    : null;
};

/**
 * The first file part in the conversation. PDFs and other files are billed by
 * the provider per page or by their own rules, not by bytes, so a bytes / 3
 * estimate would under-price them.
 */
const findFilePart = (
  value: unknown,
  path: string
): InvalidRequestField | null => {
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const found = findFilePart(item, `${path}[${index}]`);
      if (found) {
        return found;
      }
    }

    return null;
  }
  if (!isRecord(value)) {
    return null;
  }
  if (typeof value.type === "string" && FILE_PART_TYPES.has(value.type)) {
    return { param: path, message: FILES_MESSAGE };
  }
  // An image part with a PDF (or any non-image) data URL is a file in disguise.
  if (typeof value.type === "string" && IMAGE_PART_TYPES.has(value.type)) {
    const url = readImagePartUrl(value);
    if (url !== null && NON_IMAGE_DATA_URL_PATTERN.test(url)) {
      return { param: path, message: FILES_MESSAGE };
    }
  }
  for (const [key, child] of Object.entries(value)) {
    const found = findFilePart(child, `${path}.${key}`);
    if (found) {
      return found;
    }
  }

  return null;
};

/** Fields whose string value names a stored file instead of carrying it. */
const STORED_FILE_KEYS = ["file_id", "file_url"] as const;

/** Top-level Responses fields that make the gateway read stored state. */
const STORED_STATE_FIELDS = [
  "previous_response_id",
  "conversation",
  "prompt",
] as const;

/**
 * Top-level fields the walk for stored files skips: a tool's parameter schema
 * may legitimately have a property called `file_id`.
 */
const SCHEMA_FIELDS = new Set(["tools", "response_format", "text"]);

const findStoredFile = (
  value: unknown,
  path: string
): InvalidRequestField | null => {
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      const found = findStoredFile(item, `${path}[${index}]`);
      if (found) {
        return found;
      }
    }

    return null;
  }
  if (!isRecord(value)) {
    return null;
  }
  for (const [key, child] of Object.entries(value)) {
    const childPath = path === "" ? key : `${path}.${key}`;
    if (path === "" && SCHEMA_FIELDS.has(key)) {
      continue;
    }
    if (
      (STORED_FILE_KEYS as readonly string[]).includes(key) &&
      typeof child === "string"
    ) {
      return { param: childPath, message: sendInline(`\`${key}\``) };
    }
    const found = findStoredFile(child, childPath);
    if (found) {
      return found;
    }
  }

  return null;
};

const NAMESPACE_TOOL_TYPE = "namespace";

/**
 * Tool types the provider runs for a fee the gateway does not report (probes
 * of `code_interpreter` and `image_generation` came back with the tokens'
 * cost only) or with state shared in our provider account (`file_search`'s
 * vector stores). `container` is Anthropic's container tool.
 */
const DENIED_TOOL_TYPES = new Set([
  "code_interpreter",
  "image_generation",
  "file_search",
  "container",
]);

/** Anthropic code execution (`code_execution_20250825`): a container fee. */
const CODE_EXECUTION_PREFIX = "code_execution";

/**
 * `shell` runs on the client unless it names a hosted container
 * (`environment.type` other than `local`), which the provider bills apart.
 */
const isHostedShellTool = (tool: Record<string, unknown>): boolean =>
  tool.environment !== undefined &&
  !(isRecord(tool.environment) && tool.environment.type === "local");

/** A tool `type` in lower case, or null when it is not a string. */
const readLowerCaseType = (tool: Record<string, unknown>): string | null =>
  typeof tool.type === "string" ? tool.type.toLowerCase() : null;

/** Whether a tool is one the provider runs for a fee we cannot see. */
const isDeniedTool = (tool: Record<string, unknown>): boolean => {
  const type = readLowerCaseType(tool);
  if (type === null) {
    return false;
  }

  return (
    DENIED_TOOL_TYPES.has(type) ||
    type.startsWith(CODE_EXECUTION_PREFIX) ||
    (type === "shell" && isHostedShellTool(tool))
  );
};

/**
 * Whether a tool is a search tool billed per call: `web_search*`,
 * `google_search*`, `google_maps` or any type ending in `_search`
 * (`x_search`, `collections_search`, `enterprise_web_search`), except
 * `tool_search`, which only searches the request's own definitions.
 * Grok ignores the call cap and Gemini under-reports the searches, so only an
 * exact `web_search` can be priced and let through.
 */
const isSearchTool = (tool: Record<string, unknown>): boolean => {
  const type = readLowerCaseType(tool);
  if (type === null || type === "tool_search") {
    return false;
  }

  return (
    type.startsWith("web_search") ||
    type.startsWith("google_search") ||
    type === "google_maps" ||
    type.endsWith("_search")
  );
};

const MALFORMED_TOOLS_MESSAGE =
  "Поле tools должно быть массивом объектов. / tools must be an array of objects.";

const DENIED_TOOLS_MESSAGE =
  "Этот инструмент не поддерживается: его выполняет провайдер за отдельную плату или с общим хранилищем. Остальные инструменты разрешены. / This tool is not supported: the provider runs it for a separate fee or with shared storage. Other tools are allowed.";

/** A tool `type` safe to repeat back: the client's own short identifier. */
const SAFE_TOOL_TYPE = /^[A-Za-z0-9_.-]{1,64}$/;

/** A tool's `type` when it is a plain identifier, else null. */
const readSafeToolType = (tool: unknown): string | null => {
  const type = isRecord(tool) ? tool.type : undefined;

  return typeof type === "string" && SAFE_TOOL_TYPE.test(type) ? type : null;
};

/** Names the refused tool's type, so a client sees which tool to turn off. */
const deniedToolMessage = (type: string | null): string => {
  if (type === null) {
    return DENIED_TOOLS_MESSAGE;
  }

  return `Инструмент «${type}» не поддерживается: его выполняет провайдер за отдельную плату или с общим хранилищем. Остальные инструменты разрешены. / The tool "${type}" is not supported: the provider runs it for a separate fee or with shared storage. Other tools are allowed.`;
};

/** A refusal of one tool, naming its type when it is a plain identifier. */
const refuseTool = (tool: unknown, param: string): InvalidRequestField => {
  const toolType = readSafeToolType(tool);

  return {
    param,
    message: deniedToolMessage(toolType),
    ...(toolType === null ? {} : { toolType }),
  };
};

/** Whether a `web_search` tool may be used, and if not, why. */
export type WebSearchRule =
  | "allowed"
  | "wrong_route"
  | "wrong_model"
  | "unpriced";

const WEB_SEARCH_UNPRICED_MESSAGE =
  "Для этой модели веб-поиск недоступен. / Web search is not available for this model.";

const WEB_SEARCH_TOOL_TYPE = "web_search";

const WEB_SEARCH_UNAVAILABLE_MESSAGE =
  'Поддерживается только {"type": "web_search"}: один раз, на верхнем уровне, в /v1/responses для моделей OpenAI. / Only {"type": "web_search"} is supported: once, at the top level, on /v1/responses for OpenAI models.';

const WEB_SEARCH_ONCE_MESSAGE =
  "Инструмент web_search можно передать только один раз. / The web_search tool can be sent only once.";

const isWebSearchTool = (tool: unknown): boolean =>
  isRecord(tool) && tool.type === WEB_SEARCH_TOOL_TYPE;

const isNamespaceTool = (tool: unknown): tool is Record<string, unknown> =>
  isRecord(tool) && readLowerCaseType(tool) === NAMESPACE_TOOL_TYPE;

/** The refusal of a search tool that cannot be priced, naming its type. */
const refuseSearchTool = (
  tool: Record<string, unknown>,
  param: string
): InvalidRequestField => {
  const toolType = readSafeToolType(tool);

  return {
    param,
    message: WEB_SEARCH_UNAVAILABLE_MESSAGE,
    ...(toolType === null ? {} : { toolType }),
  };
};

/**
 * The first member of a namespace that is denied, a search tool or itself a
 * namespace, as a
 * refusal naming its path, or null. Even an exact `web_search` is refused
 * here: the estimate prices only a top-level one. A namespace inside a
 * namespace is refused. A namespace without a `tools` array holds nothing that costs and is left to the gateway.
 */
const findRefusedNamespaceMember = (
  namespace: Record<string, unknown>,
  param: string
): InvalidRequestField | null => {
  const members = Array.isArray(namespace.tools) ? namespace.tools : [];
  for (const [index, member] of members.entries()) {
    const memberParam = `${param}.tools[${index}]`;
    if (!isRecord(member)) {
      return { param: memberParam, message: MALFORMED_TOOLS_MESSAGE };
    }
    if (isNamespaceTool(member)) {
      return refuseTool(member, memberParam);
    }
    if (isDeniedTool(member)) {
      return refuseTool(member, memberParam);
    }
    if (isSearchTool(member)) {
      return refuseSearchTool(member, memberParam);
    }
  }

  return null;
};

/** The refusal of a `web_search` tool, or null when it may be used. */
const checkWebSearchTool = (
  param: string,
  webSearch: WebSearchRule
): InvalidRequestField | null => {
  if (webSearch === "allowed") {
    return null;
  }

  return {
    param,
    message:
      webSearch === "unpriced"
        ? WEB_SEARCH_UNPRICED_MESSAGE
        : WEB_SEARCH_UNAVAILABLE_MESSAGE,
    toolType: WEB_SEARCH_TOOL_TYPE,
  };
};

/** The refusal of one tool, or null when it may be sent. */
const checkTool = (
  tool: unknown,
  param: string,
  webSearch: WebSearchRule
): InvalidRequestField | null => {
  if (!isRecord(tool)) {
    return { param, message: MALFORMED_TOOLS_MESSAGE };
  }
  if (isNamespaceTool(tool)) {
    return findRefusedNamespaceMember(tool, param);
  }
  if (isDeniedTool(tool)) {
    return refuseTool(tool, param);
  }
  if (isWebSearchTool(tool)) {
    return checkWebSearchTool(param, webSearch);
  }
  if (isSearchTool(tool)) {
    return refuseSearchTool(tool, param);
  }

  return null;
};

/**
 * The first tool that may not be sent, as a refusal, or null. A deny-list:
 * every tool passes except those the provider runs for a fee the gateway does
 * not report or with shared state (`code_interpreter`, `image_generation`,
 * `file_search`, containers and code execution, a `shell` in a hosted
 * container) and search tools billed per call. Of those only one top-level
 * `web_search` passes, when the route, model and price allow it. An unknown
 * type passes: the gateway drops a type it does not know. An overrun of a
 * reported fee is covered by the debt allowance.
 */
const findRefusedTool = (
  tools: unknown,
  webSearch: WebSearchRule
): InvalidRequestField | null => {
  if (!Array.isArray(tools)) {
    return { param: "tools", message: MALFORMED_TOOLS_MESSAGE };
  }
  if (webSearch === "allowed") {
    const secondIndex = tools.findIndex(
      (tool, position) =>
        isWebSearchTool(tool) && tools.findIndex(isWebSearchTool) !== position
    );
    if (secondIndex !== -1) {
      return {
        param: `tools[${secondIndex}]`,
        message: WEB_SEARCH_ONCE_MESSAGE,
        toolType: WEB_SEARCH_TOOL_TYPE,
      };
    }
  }
  for (const [index, tool] of tools.entries()) {
    const refusal = checkTool(tool, `tools[${index}]`, webSearch);
    if (refusal) {
      return refusal;
    }
  }

  return null;
};

const KNOWN_TOOL_TYPES = new Set([
  "function",
  "custom",
  "namespace",
  "apply_patch",
  "tool_search",
  "shell",
  "local_shell",
  "web_search",
  "mcp",
  "computer_use_preview",
]);

const MAX_UNRECOGNIZED_TOOL_TYPES = 10;

/**
 * The distinct lower-cased types of tools (top level and namespace members)
 * outside the known set, for the request log: a hosted tool whose fee the
 * gateway does not report is invisible in the charge, so this is how a new
 * one is spotted. Only plain identifiers, at most ten. Meant for a body that
 * `findUnsupportedInput` has passed.
 */
export const listUnrecognizedToolTypes = (
  body: Record<string, unknown>
): string[] => {
  const found = new Set<string>();
  const visit = (tools: unknown): void => {
    if (!Array.isArray(tools)) {
      return;
    }
    for (const tool of tools) {
      if (!isRecord(tool) || typeof tool.type !== "string") {
        continue;
      }
      const type = tool.type.toLowerCase();
      if (!KNOWN_TOOL_TYPES.has(type) && SAFE_TOOL_TYPE.test(tool.type)) {
        found.add(type);
      }
      if (type === NAMESPACE_TOOL_TYPE) {
        visit(tool.tools);
      }
    }
  };
  visit(body.tools);

  return [...found].slice(0, MAX_UNRECOGNIZED_TOOL_TYPES);
};

/**
 * The first unsupported input of a body, or null. The gateway bills denied
 * tools (see `findRefusedTool`) and stored-reference reads on top of the
 * tokens, and neither is in the estimate, so they are refused instead of
 * priced.
 */
export const findUnsupportedInput = (
  body: Record<string, unknown>,
  shape: RequestShape,
  { webSearch }: { webSearch: WebSearchRule } = { webSearch: "wrong_route" }
): InvalidRequestField | null => {
  if (shape === "responses") {
    for (const field of STORED_STATE_FIELDS) {
      if (isPresent(body[field])) {
        return { param: field, message: sendInline(`\`${field}\``) };
      }
    }
  }

  if (isPresent(body.web_search_options)) {
    return {
      param: "web_search_options",
      message: WEB_SEARCH_UNAVAILABLE_MESSAGE,
    };
  }
  const refusedTool = isPresent(body.tools)
    ? findRefusedTool(body.tools, webSearch)
    : null;
  if (refusedTool) {
    return refusedTool;
  }

  for (const field of CONTENT_FIELDS) {
    const file = findFilePart(body[field], field);
    if (file) {
      return file;
    }
  }

  return findStoredFile(body, "");
};
