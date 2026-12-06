/**
 * The longest text of one chat message. The server schema
 * (`app/(chat)/api/chat/schema.ts`) refuses a longer one with a 400; a test
 * pins the two together.
 */
export const MAX_CHAT_MESSAGE_LENGTH = 50_000;

export const isChatMessageTooLong = (text: string): boolean =>
  text.length > MAX_CHAT_MESSAGE_LENGTH;

/** The `{count}` and `{max}` of the "too long" message, as Russian numbers. */
export const getTooLongMessageParams = (
  text: string
): { count: string; max: string } => ({
  count: text.length.toLocaleString("ru-RU"),
  max: MAX_CHAT_MESSAGE_LENGTH.toLocaleString("ru-RU"),
});
