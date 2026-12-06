/**
 * Codes the chat stream puts into the `errorText` of an `error` chunk. The
 * server never sends prose or provider text there: the client maps the code to
 * a localized message and treats anything else as `chat_stream:failed`.
 */
export const STREAM_ERROR_CODES = [
  "chat_stream:context_too_long",
  "chat_stream:too_large",
  "chat_stream:rate_limited",
  "chat_stream:unavailable",
  "chat_stream:failed",
] as const;

export type StreamErrorCode = (typeof STREAM_ERROR_CODES)[number];

export const isStreamErrorCode = (value: unknown): value is StreamErrorCode =>
  typeof value === "string" &&
  (STREAM_ERROR_CODES as readonly string[]).includes(value);
