import { convertToModelMessages, type UIMessage } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  dropUnparsableFileParts,
  sanitizeFilePartsForModel,
} from "@/server/modules/chat/drop-unparsable-file-parts";

const VALID_URL = "https://example.public.blob.vercel-storage.com/u/1/a.png";
const BROKEN_URL = "not a url";

const buildMessage = (
  role: "user" | "assistant",
  parts: unknown[]
): UIMessage => ({ id: `${role}-1`, role, parts }) as UIMessage;

describe("dropUnparsableFileParts", () => {
  it("returns the same array when every url parses", () => {
    // Arrange
    const messages = [
      buildMessage("user", [
        { type: "text", text: "hi" },
        { type: "file", url: VALID_URL, mediaType: "image/png" },
      ]),
    ];

    // Act
    const result = dropUnparsableFileParts(messages);

    // Assert
    expect(result.messages).toBe(messages);
    expect(result.droppedCount).toBe(0);
  });

  it("drops file and reasoning-file parts with a broken url and keeps the rest", () => {
    // Arrange
    const messages = [
      buildMessage("user", [
        { type: "text", text: "hi" },
        { type: "file", url: BROKEN_URL, mediaType: "image/png" },
        { type: "file", url: VALID_URL, mediaType: "image/png" },
      ]),
      buildMessage("assistant", [
        { type: "reasoning-file", url: BROKEN_URL, mediaType: "image/png" },
        { type: "text", text: "ok" },
      ]),
    ];

    // Act
    const result = dropUnparsableFileParts(messages);

    // Assert
    expect(result.droppedCount).toBe(2);
    expect(result.messages[0].parts.map((part) => part.type)).toEqual([
      "text",
      "file",
    ]);
    expect(result.messages[1].parts.map((part) => part.type)).toEqual(["text"]);
  });

  it("keeps a file part with a providerReference even without a url", () => {
    // Arrange
    const messages = [
      buildMessage("user", [
        {
          type: "file",
          url: "",
          mediaType: "image/png",
          providerReference: { a: "b" },
        },
      ]),
    ];

    // Act
    const result = dropUnparsableFileParts(messages);

    // Assert
    expect(result.droppedCount).toBe(0);
  });

  it("leaves parts of other types alone even when they carry a url field", () => {
    // Arrange
    const messages = [
      buildMessage("assistant", [
        { type: "source-url", url: BROKEN_URL, sourceId: "s" },
      ]),
    ];

    // Act
    const result = dropUnparsableFileParts(messages);

    // Assert
    expect(result.messages).toBe(messages);
  });
});

describe("sanitizeFilePartsForModel", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs one warning with the chat id and the count, never the urls", () => {
    // Arrange
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
    const messages = [
      buildMessage("user", [
        { type: "file", url: BROKEN_URL, mediaType: "image/png" },
        { type: "file", url: BROKEN_URL, mediaType: "image/png" },
      ]),
    ];

    // Act
    sanitizeFilePartsForModel(messages, "chat-1");

    // Assert
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "[chat-history] dropped file parts with an unparsable url",
      {
        chatId: "chat-1",
        count: 2,
      }
    );
  });

  it("does not log when nothing is dropped", () => {
    // Arrange
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);

    // Act
    sanitizeFilePartsForModel(
      [buildMessage("user", [{ type: "text", text: "x" }])],
      "chat-1"
    );

    // Assert
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("with the real convertToModelMessages", () => {
  const messages = [
    buildMessage("user", [
      { type: "text", text: "look" },
      { type: "file", url: BROKEN_URL, mediaType: "image/png" },
      { type: "file", url: VALID_URL, mediaType: "image/png" },
    ]),
    buildMessage("assistant", [
      { type: "reasoning-file", url: BROKEN_URL, mediaType: "image/png" },
      { type: "text", text: "seen" },
    ]),
  ];

  it("throws a TypeError without the helper", async () => {
    // Act
    const conversion = convertToModelMessages(messages);

    // Assert
    await expect(conversion).rejects.toBeInstanceOf(TypeError);
  });

  it("converts with the helper and keeps the valid parts", async () => {
    // Arrange
    const { messages: cleanedMessages } = dropUnparsableFileParts(messages);

    // Act
    const modelMessages = await convertToModelMessages(cleanedMessages);

    // Assert
    const userContent = modelMessages[0].content as { type: string }[];
    expect(userContent.map((part) => part.type)).toEqual(["text", "file"]);
  });
});
