/**
 * What the paid routes refuse before anything is priced or sent: inputs that
 * point at something the gateway would fetch or bill outside the request's
 * own bytes, and tools the gateway runs for the caller. Each refusal names
 * the field and tells the client what to send instead.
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

/** A function tool: `type: "function"`, or a flat one without a `type`. */
const isFunctionTool = (tool: unknown): boolean =>
  isRecord(tool) &&
  (tool.type === "function" ||
    (tool.type === undefined && isRecord(tool.function)));

const HOSTED_TOOLS_MESSAGE =
  "Встроенные инструменты (web_search, code_interpreter, file_search и другие) пока не поддерживаются: допустимы только функции. / Hosted tools (web_search, code_interpreter, file_search and others) are not supported yet: only function tools are allowed.";

/** A tool `type` safe to repeat back: the client's own short identifier. */
const SAFE_TOOL_TYPE = /^[A-Za-z0-9_.-]{1,64}$/;

/** A tool's `type` when it is a plain identifier, else null. */
const readSafeToolType = (tool: unknown): string | null => {
  const type = isRecord(tool) ? tool.type : undefined;

  return typeof type === "string" && SAFE_TOOL_TYPE.test(type) ? type : null;
};

/** Names the refused tool's type, so a client sees which tool to turn off. */
const hostedToolMessage = (type: string | null): string => {
  if (type === null) {
    return HOSTED_TOOLS_MESSAGE;
  }

  return `Встроенный инструмент «${type}» пока не поддерживается: допустимы только функции (type: "function"). / The hosted tool "${type}" is not supported yet: only function tools (type: "function") are allowed.`;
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
  "Веб-поиск (web_search) работает только для моделей OpenAI на /v1/responses. / Web search (web_search) works only for OpenAI models on /v1/responses.";

const WEB_SEARCH_ONCE_MESSAGE =
  "Инструмент web_search можно передать только один раз. / The web_search tool can be sent only once.";

const isWebSearchTool = (tool: unknown): boolean =>
  isRecord(tool) && tool.type === WEB_SEARCH_TOOL_TYPE;

/**
 * The first tool that is not a function tool, as a refusal, or null. A
 * `web_search` tool passes when the route, model and price allow it (once).
 */
const findHostedTool = (
  tools: unknown,
  webSearch: WebSearchRule
): InvalidRequestField | null => {
  const isWebSearchAllowed = webSearch === "allowed";
  if (!Array.isArray(tools)) {
    return { param: "tools", message: HOSTED_TOOLS_MESSAGE };
  }
  if (isWebSearchAllowed) {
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
  const index = tools.findIndex(
    (tool) =>
      !(isFunctionTool(tool) || (isWebSearchAllowed && isWebSearchTool(tool)))
  );
  if (index === -1) {
    return null;
  }

  const toolType = readSafeToolType(tools[index]);
  if (toolType === WEB_SEARCH_TOOL_TYPE) {
    return {
      param: `tools[${index}]`,
      message:
        webSearch === "unpriced"
          ? WEB_SEARCH_UNPRICED_MESSAGE
          : WEB_SEARCH_UNAVAILABLE_MESSAGE,
      toolType,
    };
  }

  return {
    param: `tools[${index}]`,
    message: hostedToolMessage(toolType),
    ...(toolType === null ? {} : { toolType }),
  };
};

/**
 * The first unsupported input of a body, or null. The gateway bills hosted
 * tools and stored-reference reads on top of the tokens, and neither is in
 * the estimate, so they are refused instead of priced.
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
    return { param: "web_search_options", message: HOSTED_TOOLS_MESSAGE };
  }
  const hostedTool = isPresent(body.tools)
    ? findHostedTool(body.tools, webSearch)
    : null;
  if (hostedTool) {
    return hostedTool;
  }

  for (const field of CONTENT_FIELDS) {
    const file = findFilePart(body[field], field);
    if (file) {
      return file;
    }
  }

  return findStoredFile(body, "");
};
