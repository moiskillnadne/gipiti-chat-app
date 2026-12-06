import {
  isStreamErrorCode,
  type StreamErrorCode,
} from "@/lib/chat/stream-error-codes";

/** Used for every outcome that has no more specific text. */
export const FALLBACK_MESSAGE_KEY = "chat.http";

/** Used for a stream error whose code is unknown (raw provider text). */
export const STREAM_FALLBACK_MESSAGE_KEY = "chat.interrupted";

/**
 * Keys (in the `errors` namespace) of the `ChatSDKError` codes the chat route
 * answers with. The server's own text for these codes is English, so it is
 * never shown; a code that is missing here gets `FALLBACK_MESSAGE_KEY`.
 * `not_found:chat` and `not_found:stream` are absent on purpose: they carry no
 * message of their own (a resume that finds nothing is silent).
 */
export const MESSAGE_KEY_BY_CHAT_SDK_CODE: Readonly<Record<string, string>> = {
  "bad_request:api": "chat.badRequest",
  "unauthorized:chat": "chat.unauthorized",
  "forbidden:chat": "chat.forbidden",
  "rate_limit:chat": "chat.rateLimited",
  "internal:chat": FALLBACK_MESSAGE_KEY,
  "offline:chat": "chat.network",
};

export const MESSAGE_KEY_BY_STREAM_CODE: Readonly<
  Record<StreamErrorCode, string>
> = {
  "chat_stream:context_too_long": "chat.contextTooLong",
  "chat_stream:too_large": "chat.tooLarge",
  "chat_stream:rate_limited": "chat.modelRateLimited",
  "chat_stream:unavailable": "chat.modelUnavailable",
  "chat_stream:failed": STREAM_FALLBACK_MESSAGE_KEY,
};

/** Codes of a request that found nothing: expected when a resume has no stream. */
export const NOT_FOUND_CODES: ReadonlySet<string> = new Set([
  "not_found:chat",
  "not_found:stream",
]);

/**
 * The two codes whose server message is already Russian and more specific
 * than a key could be (which of the two rate limits was hit, what went wrong).
 */
const CODES_WITH_LOCALIZED_SERVER_MESSAGE: ReadonlySet<string> = new Set([
  "rate_limit:chat",
  "internal:chat",
]);

/** Codes where sending the same message again cannot work. */
const NON_RETRYABLE_CODES: ReadonlySet<string> = new Set([
  "bad_request:api",
  "unauthorized:chat",
  "forbidden:chat",
]);

const CYRILLIC_LETTER = /[А-Яа-яЁё]/;

/** The server's message for a code that has a localized one, else null. */
export const pickLocalizedServerMessage = (
  code: string,
  serverMessage: string | undefined
): string | null => {
  if (!CODES_WITH_LOCALIZED_SERVER_MESSAGE.has(code)) {
    return null;
  }
  const message = serverMessage?.trim();
  return message && CYRILLIC_LETTER.test(message) ? message : null;
};

export const getChatSdkMessageKey = (code: string): string =>
  MESSAGE_KEY_BY_CHAT_SDK_CODE[code] ?? FALLBACK_MESSAGE_KEY;

export const isChatSdkCodeRetryable = (code: string): boolean =>
  !NON_RETRYABLE_CODES.has(code);

/**
 * The key for the text of an `error` stream chunk. Anything that is not a
 * known code (raw provider text, an SDK message) gets the generic key, and the
 * text itself is never used.
 */
export const getStreamErrorMessageKey = (errorText: string): string =>
  isStreamErrorCode(errorText)
    ? MESSAGE_KEY_BY_STREAM_CODE[errorText]
    : STREAM_FALLBACK_MESSAGE_KEY;
