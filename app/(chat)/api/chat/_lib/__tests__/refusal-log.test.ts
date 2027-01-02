import { describe, expect, it } from "vitest";
import { buildChatRefusalLogContext, readRawChatId } from "../refusal-log";

const CHAT_ID = "0b6c1c3e-5d1a-4a56-9f0e-3a2c7f6a9d11";

describe("buildChatRefusalLogContext", () => {
  it("keeps only the code, status and ids", () => {
    const context = buildChatRefusalLogContext({
      code: "bad_request:api",
      status: 400,
      userId: "user-1",
      chatId: CHAT_ID,
      // @ts-expect-error extra fields must be dropped at runtime
      messageText: "my secret question",
    });

    expect(context).toEqual({
      code: "bad_request:api",
      status: 400,
      userId: "user-1",
      chatId: CHAT_ID,
    });
  });
});

describe("buildChatRefusalLogContext for the app", () => {
  it("keeps the client, also when there is none", () => {
    const context = buildChatRefusalLogContext({
      code: "rate_limit:chat",
      status: 429,
      client: null,
    });

    expect(context).toHaveProperty("client", null);
  });
});

describe("readRawChatId", () => {
  it("returns a UUID-shaped id", () => {
    expect(readRawChatId({ id: CHAT_ID, message: { text: "hi" } })).toBe(
      CHAT_ID
    );
  });

  it.each([[{ id: "not-a-uuid" }], [{ id: 42 }], [{}], [null], ["text"]])(
    "returns nothing for %j",
    (rawBody) => {
      expect(readRawChatId(rawBody)).toBeUndefined();
    }
  );
});
