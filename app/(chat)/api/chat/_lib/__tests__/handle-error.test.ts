import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatSDKError } from "@/lib/errors";
import { handleChatError } from "../handle-error";

const request = new Request("https://example.test/api/chat", {
  headers: { "x-vercel-id": "iad1::abc" },
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("handleChatError", () => {
  it("turns an unknown error into a 500 internal:chat with a Russian message", async () => {
    vi.spyOn(console, "error").mockReturnValue(undefined);

    const response = await handleChatError(new Error("db down"), request);
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.code).toBe("internal:chat");
    expect(body.message).toContain("ошибки на сервере");
  });

  it("passes a ChatSDKError through unchanged", async () => {
    vi.spyOn(console, "warn").mockReturnValue(undefined);

    const response = await handleChatError(
      new ChatSDKError("rate_limit:chat", undefined, "Слишком часто"),
      request
    );
    const body = await response.json();

    expect(response.status).toBe(429);
    expect(body).toMatchObject({
      code: "rate_limit:chat",
      message: "Слишком часто",
    });
  });

  it("no longer maps the gateway credit-card message to activate_gateway", async () => {
    vi.spyOn(console, "error").mockReturnValue(undefined);

    const response = await handleChatError(
      new Error(
        "AI Gateway requires a valid credit card on file to service requests"
      ),
      request
    );
    const body = await response.json();

    expect(body.code).toBe("internal:chat");
  });

  it("logs a refusal with ids and no message", async () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    await handleChatError(new ChatSDKError("forbidden:chat"), request, {
      userId: "user-1",
      chatId: "chat-1",
    });

    expect(warn).toHaveBeenCalledWith("[chat-refused]", {
      code: "forbidden:chat",
      status: 403,
      userId: "user-1",
      chatId: "chat-1",
    });
  });

  it("answers a database failure as 500 internal:chat, not as a refusal", async () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
    const logError = vi.spyOn(console, "error").mockReturnValue(undefined);

    const response = await handleChatError(
      new ChatSDKError("bad_request:database", "Failed to save chat"),
      request,
      { userId: "user-1", chatId: "chat-1" }
    );
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body.code).toBe("internal:chat");
    expect(warn).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalled();
  });

  it("does not log a refusal for quota_exceeded", async () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    await handleChatError(new ChatSDKError("quota_exceeded:chat"), request);

    expect(warn).not.toHaveBeenCalled();
  });
});
