import { describe, expect, it } from "vitest";

import { ChatSDKError } from "@/lib/errors";
import { HttpResponseError } from "@/lib/http-response-error";
import { createTranslator } from "@/lib/i18n/format";
import errorMessages from "../../messages/ru.errors.json" with { type: "json" };

import { describeChatError, MESSAGE_KEY_BY_KIND } from "../chat-error-view";

describe("describeChatError", () => {
  it.each([
    "Failed to fetch",
    "Load failed",
    "NetworkError when attempting to fetch resource.",
  ])("treats a fetch TypeError (%s) as a network error", (message) => {
    const view = describeChatError(new TypeError(message));

    expect(view.kind).toBe("network");
    expect(view.toastMessageKey).toBe("chat.network");
    expect(view.logContext).toEqual({ kind: "network", name: "TypeError" });
  });

  it("maps the offline ChatSDKError to network", () => {
    const view = describeChatError(new ChatSDKError("offline:chat"));

    expect(view.kind).toBe("network");
    expect(view.toastMessageKey).toBe("chat.network");
    expect(view.logContext.code).toBe("offline:chat");
  });

  it("maps quota_exceeded to quota with no toast text", () => {
    const view = describeChatError(new ChatSDKError("quota_exceeded:chat"));

    expect(view.kind).toBe("quota");
    expect(view.toastMessageKey).toBeNull();
    expect(view.logContext).toEqual({
      kind: "quota",
      status: 429,
      code: "quota_exceeded:chat",
    });
  });

  it("maps the AI Gateway credit card error to gateway_card", () => {
    const view = describeChatError(
      new ChatSDKError("bad_request:activate_gateway")
    );

    expect(view.kind).toBe("gateway_card");
    expect(view.toastMessageKey).toBeNull();
  });

  it("keeps the server message for other ChatSDKErrors", () => {
    const view = describeChatError(
      new ChatSDKError("rate_limit:chat", undefined, "Слишком часто")
    );

    expect(view.kind).toBe("chat_sdk");
    expect(view.toastMessageKey).toBeNull();
    expect(view.serverMessage).toBe("Слишком часто");
    expect(view.logContext.code).toBe("rate_limit:chat");
  });

  it("maps an HttpResponseError to http and logs the status", () => {
    const view = describeChatError(new HttpResponseError(504));

    expect(view.kind).toBe("http");
    expect(view.toastMessageKey).toBe("chat.http");
    expect(view.logContext).toEqual({ kind: "http", status: 504 });
  });

  it("maps a plain Error from the stream to stream", () => {
    const view = describeChatError(new Error("model exploded"));

    expect(view.kind).toBe("stream");
    expect(view.toastMessageKey).toBe("chat.interrupted");
  });

  it("maps a non-Error value to unknown", () => {
    const view = describeChatError("boom");

    expect(view.kind).toBe("unknown");
    expect(view.toastMessageKey).toBe("chat.interrupted");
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
    expect(view.toastMessageKey).toBe("chat.connectionLost");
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

  it("resolves every toast key to a real string in ru.errors.json", () => {
    const translate = createTranslator({ errors: errorMessages }, "errors");
    const keys = Object.values(MESSAGE_KEY_BY_KIND);

    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const text = translate(key as string);
      expect(text).not.toBe(key);
      expect(text.length).toBeGreaterThan(0);
    }
    expect(MESSAGE_KEY_BY_KIND.connection_lost).toBeDefined();
  });
});
