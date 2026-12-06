/**
 * Retries the AI SDK may make for one call of a chat turn: none.
 *
 * Every model goes through `@ai-sdk/gateway`, and the SDK retries a gateway
 * error that is marked retryable (408, 409, 429, 5xx) with a backoff. For a
 * chat turn that delays the error the user sees. For an image or a video it can
 * start a second paid generation, and `generateImage` also retries a result
 * with no image. A failed turn is retried by the user, who sees the error.
 *
 * Not used by `generateTitleFromUserMessage`: a title is a cheap background
 * call and keeps the SDK default.
 */
export const CHAT_TURN_MAX_RETRIES = 0;
