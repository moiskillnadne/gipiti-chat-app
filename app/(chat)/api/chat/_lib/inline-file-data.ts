import type { FilePart, ModelMessage } from "ai";

const HTTP_URL_PATTERN = /^https?:\/\//i;

const isReferenceData = (data: FilePart["data"]): boolean => {
  if (data instanceof URL) {
    return true;
  }
  if (typeof data === "string") {
    return HTTP_URL_PATTERN.test(data);
  }
  if (typeof data === "object" && data !== null && "type" in data) {
    return data.type === "url" || data.type === "reference";
  }
  return false;
};

/**
 * True when a message carries file bytes inline (not by URL or provider
 * reference). Telemetry base64-encodes such bytes into the prompt attribute of
 * every step's span, so a turn that sends inline images must not record inputs.
 */
export const hasInlineFileData = (messages: ModelMessage[]): boolean =>
  messages.some(
    (message) =>
      (message.role === "user" || message.role === "assistant") &&
      Array.isArray(message.content) &&
      (message.content as Array<{ type: string }>).some(
        (part) =>
          part.type === "file" && !isReferenceData((part as FilePart).data)
      )
  );
