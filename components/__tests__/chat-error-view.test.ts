import { describe, expect, it } from "vitest";

import { EMAIL_BONUS_OFFER_CAUSE } from "@/lib/billing/email-bonus-offer";
import { ChatSDKError, type ErrorCode } from "@/lib/errors";
import { HttpResponseError } from "@/lib/http-response-error";
import { createTranslator } from "@/lib/i18n/format";
import errorMessages from "../../messages/ru.errors.json" with { type: "json" };
import {
  MESSAGE_KEY_BY_CHAT_SDK_CODE,
  MESSAGE_KEY_BY_STREAM_CODE,
} from "../chat-error-messages";
import {
  describeChatError,
  MESSAGE_KEY_BY_KIND,
  resolveChatErrorText,
} from "../chat-error-view";

const translate = createTranslator({ errors: errorMessages }, "errors");

const RUSSIAN_MESSAGE = "Слишком много запросов. Дождитесь ответа.";
const ENGLISH_MESSAGE = "Too many requests. Please try again later.";

/** Codes the server may send; `internal:chat` is not in `ErrorCode` yet. */
const asCode = (code: string): ErrorCode => code as ErrorCode;

describe("describeChatError", () => {
  it.each([
    "Failed to fetch",
    "Load failed",
    "NetworkError when attempting to fetch resource.",
  ])("treats a fetch TypeError (%s) as a network error", (message) => {
    const view = describeChatError(new TypeError(message));

    expect(view.kind).toBe("network");
    expect(view.messageKey).toBe("chat.network");
    expect(view.logContext).toEqual({ kind: "network", name: "TypeError" });
  });

  it("maps the offline ChatSDKError to network", () => {
    const view = describeChatError(new ChatSDKError("offline:chat"));

    expect(view.kind).toBe("network");
    expect(view.messageKey).toBe("chat.network");
    expect(view.logContext.code).toBe("offline:chat");
  });

  it("maps quota_exceeded to quota with no text of its own", () => {
    const view = describeChatError(new ChatSDKError("quota_exceeded:chat"));

    expect(view.kind).toBe("quota");
    expect(view.messageKey).toBeNull();
    expect(view.isRetryable).toBe(false);
    expect(view.logContext).toEqual({
      kind: "quota",
      status: 429,
      code: "quota_exceeded:chat",
    });
  });

  it.each([
    [EMAIL_BONUS_OFFER_CAUSE, true],
    [undefined, false],
  ])("reads the email bonus offer from the cause %s", (cause, isOffered) => {
    const view = describeChatError(
      new ChatSDKError("quota_exceeded:chat", cause)
    );

    expect(view.isEmailBonusOffered).toBe(isOffered);
    expect(view.kind).toBe("quota");
  });

  it("treats the old AI Gateway card error as an ordinary server error", () => {
    const view = describeChatError(
      new ChatSDKError("bad_request:activate_gateway")
    );

    expect(view.kind).toBe("chat_sdk");
    expect(view.messageKey).toBe("chat.http");
    expect(view.serverMessage).toBeNull();
  });

  it.each([
    ["bad_request:api", "chat.badRequest"],
    ["unauthorized:chat", "chat.unauthorized"],
    ["forbidden:chat", "chat.forbidden"],
    ["conflict:chat", "chat.modelMismatch"],
    ["rate_limit:chat", "chat.rateLimited"],
    ["internal:chat", "chat.http"],
    ["not_found:chat", "chat.http"],
    ["not_found:stream", "chat.http"],
    ["some_new:chat", "chat.http"],
  ])("maps the code %s to the key %s", (code, expectedKey) => {
    const view = describeChatError(
      new ChatSDKError(asCode(code), undefined, ENGLISH_MESSAGE)
    );

    expect(view.kind).toBe("chat_sdk");
    expect(view.messageKey).toBe(expectedKey);
    expect(view.logContext.code).toBe(code);
  });

  it.each([
    "bad_request:api",
    "unauthorized:chat",
    "forbidden:chat",
    "conflict:chat",
    "not_found:chat",
  ])("never shows the English server text of %s", (code) => {
    const view = describeChatError(
      new ChatSDKError(asCode(code), undefined, ENGLISH_MESSAGE)
    );

    expect(view.serverMessage).toBeNull();
    expect(resolveChatErrorText(view, translate)).not.toContain("Too many");
  });

  it.each(["rate_limit:chat", "internal:chat"])(
    "shows the Russian server message of %s",
    (code) => {
      const view = describeChatError(
        new ChatSDKError(asCode(code), undefined, RUSSIAN_MESSAGE)
      );

      expect(view.serverMessage).toBe(RUSSIAN_MESSAGE);
      expect(resolveChatErrorText(view, translate)).toBe(RUSSIAN_MESSAGE);
    }
  );

  it.each(["rate_limit:chat", "internal:chat"])(
    "falls back to the key for %s when the server message is English or empty",
    (code) => {
      for (const message of [ENGLISH_MESSAGE, "", "   "]) {
        const view = describeChatError(
          new ChatSDKError(asCode(code), undefined, message)
        );
        const expectedKey =
          code === "rate_limit:chat" ? "chat.rateLimited" : "chat.http";

        expect(view.serverMessage).toBeNull();
        expect(resolveChatErrorText(view, translate)).toBe(
          translate(expectedKey)
        );
      }
    }
  );

  it("does not offer a retry for refusals a retry cannot change", () => {
    const retryable = (code: string): boolean =>
      describeChatError(new ChatSDKError(asCode(code))).isRetryable;

    expect(retryable("bad_request:api")).toBe(false);
    expect(retryable("unauthorized:chat")).toBe(false);
    expect(retryable("forbidden:chat")).toBe(false);
    expect(retryable("conflict:chat")).toBe(false);
    expect(retryable("rate_limit:chat")).toBe(true);
    expect(retryable("internal:chat")).toBe(true);
  });

  it("maps an HttpResponseError to http and logs the status", () => {
    const view = describeChatError(new HttpResponseError(504));

    expect(view.kind).toBe("http");
    expect(view.messageKey).toBe("chat.http");
    expect(view.logContext).toEqual({ kind: "http", status: 504 });
  });

  it.each(Object.keys(MESSAGE_KEY_BY_STREAM_CODE))(
    "maps the stream code %s to its key",
    (code) => {
      const view = describeChatError(new Error(code));

      expect(view.kind).toBe("stream");
      expect(view.isRetryable).toBe(true);
      expect(view.messageKey).toBe(
        MESSAGE_KEY_BY_STREAM_CODE[
          code as keyof typeof MESSAGE_KEY_BY_STREAM_CODE
        ]
      );
      expect(view.logContext).toEqual({ kind: "stream", name: "Error", code });
    }
  );

  it("shows the generic text for raw provider text and keeps it out of the log", () => {
    const rawText = "raw provider text with secrets";
    const view = describeChatError(new Error(rawText));

    expect(view.messageKey).toBe("chat.interrupted");
    expect(view.serverMessage).toBeNull();
    expect(JSON.stringify(view)).not.toContain(rawText);
  });

  it("maps a non-Error value to unknown", () => {
    const view = describeChatError("boom");

    expect(view.kind).toBe("unknown");
    expect(view.messageKey).toBe("chat.interrupted");
    expect(view.logContext).toEqual({ kind: "unknown" });
  });

  it("never puts the error message into the log context", () => {
    const secretText = "my secret prompt text";
    const errors: unknown[] = [
      new TypeError(secretText),
      new Error(secretText),
      new ChatSDKError("rate_limit:chat", secretText, secretText),
      secretText,
    ];

    for (const error of errors) {
      const serialized = JSON.stringify(describeChatError(error).logContext);
      expect(serialized).not.toContain(secretText);
    }
  });

  it("tells a TypeError after the stream started to reload, not to resend", () => {
    const view = describeChatError(new TypeError("network error"), {
      hasStreamStarted: true,
    });

    expect(view.kind).toBe("connection_lost");
    expect(view.messageKey).toBe("chat.connectionLost");
    expect(view.isRetryable).toBe(false);
    expect(view.logContext).toEqual({
      kind: "connection_lost",
      name: "TypeError",
    });
  });

  it("keeps stream for a plain Error even when the stream started", () => {
    const view = describeChatError(new Error("boom"), {
      hasStreamStarted: true,
    });

    expect(view.kind).toBe("stream");
    expect(view.logContext).toEqual({ kind: "stream", name: "Error" });
  });
});

describe("message keys", () => {
  it("resolve to a real string in ru.errors.json", () => {
    const keys = [
      ...Object.values(MESSAGE_KEY_BY_KIND),
      ...Object.values(MESSAGE_KEY_BY_CHAT_SDK_CODE),
      ...Object.values(MESSAGE_KEY_BY_STREAM_CODE),
    ];

    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const text = translate(key as string);
      expect(text).not.toBe(key);
      expect(text.length).toBeGreaterThan(0);
    }
    expect(MESSAGE_KEY_BY_KIND.connection_lost).toBeDefined();
  });

  it("have a Russian text for the retry failure toast", () => {
    expect(translate("chat.retryFailed")).not.toBe("chat.retryFailed");
  });
});
