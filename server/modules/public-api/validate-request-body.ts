/**
 * What the paid routes refuse before anything is priced or sent: inputs that
 * point at something the gateway would fetch or bill outside the request's
 * own bytes, and tools the gateway runs for the caller. Each refusal names
 * the field and tells the client what to send instead.
 */
import type { RequestShape } from "@/server/modules/public-api/estimate-cost";

export type InvalidRequestField = { param: string; message: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isPresent = (value: unknown): boolean =>
  value !== undefined && value !== null;

const sendInline = (what: string): string =>
  `${what} не поддерживается: передайте содержимое прямо в запросе. / ${what} is not supported yet: send the content inline in the request.`;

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

/**
 * The first unsupported input of a body, or null. The gateway bills hosted
 * tools and stored-reference reads on top of the tokens, and neither is in
 * the estimate, so they are refused instead of priced.
 */
export const findUnsupportedInput = (
  body: Record<string, unknown>,
  shape: RequestShape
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
  if (
    isPresent(body.tools) &&
    (!Array.isArray(body.tools) || !body.tools.every(isFunctionTool))
  ) {
    return { param: "tools", message: HOSTED_TOOLS_MESSAGE };
  }

  return findStoredFile(body, "");
};
