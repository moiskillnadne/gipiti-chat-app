const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ChatRefusalLogContext = {
  code: string;
  status: number;
  userId?: string;
  chatId?: string;
  /** The mobile app of a v1 request, `android 1.0.1`; the website sends none. */
  client?: string | null;
};

/**
 * The fields of a `[chat-refused]` log line. Only identifiers and the error
 * code: never message text and never values from a validation failure.
 */
export const buildChatRefusalLogContext = ({
  code,
  status,
  userId,
  chatId,
  client,
}: ChatRefusalLogContext): ChatRefusalLogContext => ({
  code,
  status,
  userId,
  chatId,
  ...(client !== undefined && { client }),
});

/** The chat id of a raw, unvalidated body, only when it looks like a UUID. */
export const readRawChatId = (rawBody: unknown): string | undefined => {
  if (typeof rawBody !== "object" || rawBody === null) {
    return;
  }
  const { id } = rawBody as { id?: unknown };
  return typeof id === "string" && UUID_PATTERN.test(id) ? id : undefined;
};

/** Logs a request the chat endpoint refused before any turn was prepared. */
export const logChatRefused = (context: ChatRefusalLogContext): void => {
  console.warn("[chat-refused]", buildChatRefusalLogContext(context));
};
