import type { CallToolResult } from "@ai-sdk/mcp";
import { MAX_RESULT_CHARS } from "@/server/modules/integrations/integration-config";

const LONE_SURROGATE_AT_END = /[\uD800-\uDBFF]$/;
const EMPTY_RESULT = "Done. The service returned no text.";

export type ToolResultText = { isError: boolean; text: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

export const cutText = (text: string, maxChars: number): string =>
  text.length <= maxChars
    ? text
    : `${text.slice(0, maxChars).replace(LONE_SURROGATE_AT_END, "")}\n[cut at ${maxChars} characters]`;

const toLine = (item: unknown): string => {
  if (!isRecord(item)) {
    return "";
  }
  if (item.type === "text" && typeof item.text === "string") {
    return item.text;
  }
  // A link is named in words for the model; nothing is fetched.
  if (item.type === "resource_link" && typeof item.uri === "string") {
    return typeof item.name === "string"
      ? `${item.name}: ${item.uri}`
      : item.uri;
  }
  const { resource } = item;
  if (isRecord(resource) && typeof resource.text === "string") {
    return resource.text;
  }

  return `[${String(item.type)} content left out]`;
};

/** What a service answered, as bounded text: files and pictures are named only. */
export const toResultText = (result: CallToolResult): ToolResultText => {
  const content: unknown = "content" in result ? result.content : undefined;
  const lines = Array.isArray(content) ? content.map(toLine) : [];
  const structured: unknown =
    "structuredContent" in result ? result.structuredContent : undefined;
  const text =
    lines.filter(Boolean).join("\n") ||
    (structured === undefined ? "" : JSON.stringify(structured));

  return {
    isError: "isError" in result && result.isError === true,
    text: cutText(text || EMPTY_RESULT, MAX_RESULT_CHARS),
  };
};
