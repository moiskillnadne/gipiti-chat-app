import { describe, expect, it } from "vitest";

import { chatModelIds } from "@/lib/ai/models";
import { MAX_MESSAGE_PARTS, postRequestBodySchema } from "../schema";

const CHAT_ID = "3f0b2c1e-6f0a-4d53-9f0e-1c2d3e4f5a6b";
const MESSAGE_ID = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

const bodyWithFileUrl = (url: string): unknown => ({
  id: CHAT_ID,
  message: {
    id: MESSAGE_ID,
    role: "user",
    parts: [
      { type: "file", mediaType: "text/plain", name: "notes.txt", url },
      { type: "text", text: "Summarize" },
    ],
  },
  selectedChatModel: chatModelIds[0],
});

describe("postRequestBodySchema projectId", () => {
  const body = bodyWithFileUrl(
    "https://store.public.blob.vercel-storage.com/notes.txt"
  ) as Record<string, unknown>;

  it("accepts a uuid beside selectedProjectId", () => {
    const result = postRequestBodySchema.safeParse({
      ...body,
      projectId: CHAT_ID,
      selectedProjectId: MESSAGE_ID,
    });

    expect(result.data?.projectId).toBe(CHAT_ID);
    expect(result.data?.selectedProjectId).toBe(MESSAGE_ID);
  });

  it("rejects a value that is not a uuid", () => {
    const result = postRequestBodySchema.safeParse({
      ...body,
      projectId: "my-project",
    });

    expect(result.success).toBe(false);
  });
});

describe("postRequestBodySchema file part url", () => {
  it("accepts an attachment stored in Vercel Blob", () => {
    const result = postRequestBodySchema.safeParse(
      bodyWithFileUrl("https://store.public.blob.vercel-storage.com/notes.txt")
    );

    expect(result.success).toBe(true);
  });

  it.each([
    ["an internal address", "http://169.254.169.254/latest/meta-data/"],
    ["a foreign host", "https://example.com/notes.txt"],
    ["a data URL", "data:text/plain;base64,aGk="],
  ])("rejects %s", (_label, url) => {
    const result = postRequestBodySchema.safeParse(bodyWithFileUrl(url));

    expect(result.success).toBe(false);
  });
});

const bodyWithParts = (parts: unknown[]): unknown => ({
  id: CHAT_ID,
  message: { id: MESSAGE_ID, role: "user", parts },
  selectedChatModel: chatModelIds[0],
});

describe("postRequestBodySchema parts length", () => {
  it("accepts a message with as many parts as the limit", () => {
    const parts = Array.from({ length: MAX_MESSAGE_PARTS }, () => ({
      type: "text",
      text: "a",
    }));

    const result = postRequestBodySchema.safeParse(bodyWithParts(parts));

    expect(result.data?.message.parts).toHaveLength(MAX_MESSAGE_PARTS);
  });

  it("refuses a longer list without reading its elements", () => {
    const parts = Array.from({ length: MAX_MESSAGE_PARTS + 1 }, () => 0);

    const result = postRequestBodySchema.safeParse(bodyWithParts(parts));

    expect(result.error?.issues).toMatchObject([
      { code: "too_big", path: ["message", "parts"] },
    ]);
  });

  it("still names the bad element of a list within the limit", () => {
    const result = postRequestBodySchema.safeParse(bodyWithParts([0]));

    expect(result.error?.issues[0].path).toEqual(["message", "parts", 0]);
  });
});
