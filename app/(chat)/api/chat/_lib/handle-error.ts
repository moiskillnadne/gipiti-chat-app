import { ChatSDKError, visibilityBySurface } from "@/lib/errors";
import { getTranslations } from "@/lib/i18n/translate";
import { logChatRefused } from "./refusal-log";

export type ChatErrorContext = {
  userId?: string;
  chatId?: string;
};

/**
 * Map an unhandled POST error to a Response. A ChatSDKError of a `response`
 * surface passes through; a refusal (anything but `quota_exceeded`) is also
 * written to the log with ids only. Everything else, including a log-only
 * surface such as the database (an outage, not a refusal: the chat and the
 * message are often saved by then, so a 4xx would invite a duplicate send), is
 * logged with the Vercel request id and answered as a 500 `internal:chat` with
 * a Russian message.
 */
export async function handleChatError(
  error: unknown,
  request: Request,
  context: ChatErrorContext = {}
): Promise<Response> {
  if (
    error instanceof ChatSDKError &&
    visibilityBySurface[error.surface] === "response"
  ) {
    if (error.type !== "quota_exceeded") {
      logChatRefused({
        code: `${error.type}:${error.surface}`,
        status: error.statusCode,
        ...context,
      });
    }
    return error.toResponse();
  }

  const vercelId = request.headers.get("x-vercel-id");
  console.error("Unhandled error in chat API:", error, {
    vercelId,
    ...context,
    ...(error instanceof ChatSDKError && {
      code: `${error.type}:${error.surface}`,
      cause: error.cause,
    }),
  });
  const t = await getTranslations("chat");
  return new ChatSDKError(
    "internal:chat",
    undefined,
    t("errors.internal")
  ).toResponse();
}
