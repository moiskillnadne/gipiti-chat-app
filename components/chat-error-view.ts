import { ChatSDKError } from "@/lib/errors";
import { HttpResponseError } from "@/lib/http-response-error";

export type ChatErrorKind =
  | "quota"
  | "gateway_card"
  | "chat_sdk"
  | "network"
  | "connection_lost"
  | "http"
  | "stream"
  | "unknown";

/** What is safe to send to the log: never the error message or user text. */
export type ChatErrorLogContext = {
  kind: ChatErrorKind;
  status?: number;
  code?: string;
  /** Class name of an Error (never its message). */
  name?: string;
};

export type ChatErrorContext = {
  /** The first stream part of the failed request had already arrived. */
  hasStreamStarted: boolean;
};

export type ChatErrorView = {
  kind: ChatErrorKind;
  /** Key in the `errors` namespace; null when the text comes from the server. */
  toastMessageKey: string | null;
  /** The server's own message for `chat_sdk`; null otherwise. */
  serverMessage: string | null;
  logContext: ChatErrorLogContext;
};

const GATEWAY_CARD_MARKER = "AI Gateway requires a valid credit card";

export const MESSAGE_KEY_BY_KIND: Partial<Record<ChatErrorKind, string>> = {
  network: "chat.network",
  connection_lost: "chat.connectionLost",
  http: "chat.http",
  stream: "chat.interrupted",
  unknown: "chat.interrupted",
};

const buildView = (
  kind: ChatErrorKind,
  logExtras: Omit<ChatErrorLogContext, "kind"> = {},
  serverMessage: string | null = null
): ChatErrorView => ({
  kind,
  toastMessageKey: MESSAGE_KEY_BY_KIND[kind] ?? null,
  serverMessage,
  logContext: { kind, ...logExtras },
});

/**
 * Describes an error from `useChat`'s `onError`. A failed `fetch` is a
 * `TypeError` in every browser (the wording differs: "Failed to fetch",
 * "Load failed", "NetworkError when attempting to fetch resource"), so the
 * class is the signal, not the message.
 */
export const describeChatError = (
  error: unknown,
  { hasStreamStarted }: ChatErrorContext = { hasStreamStarted: false }
): ChatErrorView => {
  if (error instanceof ChatSDKError) {
    const code = `${error.type}:${error.surface}`;
    const logExtras = { status: error.statusCode, code };

    if (error.type === "quota_exceeded") {
      return buildView("quota", logExtras);
    }
    if (error.type === "offline") {
      return buildView("network", logExtras);
    }
    if (error.message?.includes(GATEWAY_CARD_MARKER)) {
      return buildView("gateway_card", logExtras);
    }
    return buildView("chat_sdk", logExtras, error.message);
  }

  if (error instanceof HttpResponseError) {
    return buildView("http", { status: error.status });
  }

  // A dropped connection after the stream began: the server keeps the turn
  // going, so "send again" would duplicate and double-charge it.
  if (error instanceof TypeError) {
    return buildView(hasStreamStarted ? "connection_lost" : "network", {
      name: error.name,
    });
  }

  if (error instanceof Error) {
    return buildView("stream", { name: error.name });
  }

  return buildView("unknown");
};
