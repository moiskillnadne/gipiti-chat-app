import {
  FALLBACK_MESSAGE_KEY,
  getChatSdkMessageKey,
  getStreamErrorMessageKey,
  isChatSdkCodeRetryable,
  pickLocalizedServerMessage,
} from "@/components/chat-error-messages";
import { EMAIL_BONUS_OFFER_CAUSE } from "@/lib/billing/email-bonus-offer";
import { isStreamErrorCode } from "@/lib/chat/stream-error-codes";
import { ChatSDKError } from "@/lib/errors";
import { HttpResponseError } from "@/lib/http-response-error";

export type ChatErrorKind =
  | "quota"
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
  /**
   * Key in the `errors` namespace. Null only for quota, which has a dialog
   * of its own instead of a text.
   */
  messageKey: string | null;
  /**
   * The server's message, set only where it is already localized and more
   * specific than the key (`rate_limit:chat`, `internal:chat`); it wins over
   * `messageKey`.
   */
  serverMessage: string | null;
  /** Sending the same turn again can help. */
  isRetryable: boolean;
  /** A quota refusal of an account that can get the email bonus. */
  isEmailBonusOffered: boolean;
  logContext: ChatErrorLogContext;
};

export const MESSAGE_KEY_BY_KIND: Partial<Record<ChatErrorKind, string>> = {
  network: "chat.network",
  connection_lost: "chat.connectionLost",
  http: FALLBACK_MESSAGE_KEY,
  stream: "chat.interrupted",
  unknown: "chat.interrupted",
};

/** Kinds where the server finishes the turn itself: sending again would duplicate it. */
const NON_RETRYABLE_KINDS: ReadonlySet<ChatErrorKind> = new Set([
  "quota",
  "connection_lost",
]);

type ViewOverrides = {
  messageKey?: string | null;
  serverMessage?: string | null;
  isRetryable?: boolean;
  isEmailBonusOffered?: boolean;
};

const buildView = (
  kind: ChatErrorKind,
  logExtras: Omit<ChatErrorLogContext, "kind"> = {},
  overrides: ViewOverrides = {}
): ChatErrorView => ({
  kind,
  messageKey:
    overrides.messageKey === undefined
      ? (MESSAGE_KEY_BY_KIND[kind] ?? null)
      : overrides.messageKey,
  serverMessage: overrides.serverMessage ?? null,
  isRetryable: overrides.isRetryable ?? !NON_RETRYABLE_KINDS.has(kind),
  isEmailBonusOffered: overrides.isEmailBonusOffered ?? false,
  logContext: { kind, ...logExtras },
});

/** The text to show for a view; `translate` is the `errors` namespace. */
export const resolveChatErrorText = (
  view: ChatErrorView,
  translate: (key: string) => string
): string =>
  view.serverMessage ?? translate(view.messageKey ?? FALLBACK_MESSAGE_KEY);

/**
 * Describes an error from `useChat`'s `onError`. A failed `fetch` is a
 * `TypeError` in every browser (the wording differs: "Failed to fetch",
 * "Load failed", "NetworkError when attempting to fetch resource"), so the
 * class is the signal, not the message. No server or provider prose ever ends
 * up in the view except the two localized messages `pickLocalizedServerMessage`
 * lets through.
 */
export const describeChatError = (
  error: unknown,
  { hasStreamStarted }: ChatErrorContext = { hasStreamStarted: false }
): ChatErrorView => {
  if (error instanceof ChatSDKError) {
    const code: string = `${error.type}:${error.surface}`;
    const logExtras = { status: error.statusCode, code };

    if (error.type === "quota_exceeded") {
      return buildView("quota", logExtras, {
        messageKey: null,
        isEmailBonusOffered: error.cause === EMAIL_BONUS_OFFER_CAUSE,
      });
    }
    if (error.type === "offline") {
      return buildView("network", logExtras);
    }
    return buildView("chat_sdk", logExtras, {
      messageKey: getChatSdkMessageKey(code),
      serverMessage: pickLocalizedServerMessage(code, error.message),
      isRetryable: isChatSdkCodeRetryable(code),
    });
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

  // The SDK surfaces an `error` stream chunk as a plain Error whose message is
  // the chunk's `errorText`: a code, or (until the server sends codes only)
  // raw provider text that must not reach the screen or the log.
  if (error instanceof Error) {
    return buildView(
      "stream",
      {
        name: error.name,
        ...(isStreamErrorCode(error.message) && { code: error.message }),
      },
      { messageKey: getStreamErrorMessageKey(error.message) }
    );
  }

  return buildView("unknown");
};
