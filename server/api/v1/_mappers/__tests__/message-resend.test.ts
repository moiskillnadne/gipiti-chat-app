import { describe, expect, it } from "vitest";

import { postRequestBodySchema } from "@/app/(chat)/api/chat/schema";
import { chatModelIds } from "@/lib/ai/models";
import { toMessageDto } from "@/server/api/v1/_mappers/message";

const STORE = "https://store.public.blob.vercel-storage.com";
const ID = "c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f";

describe("a user's message read back and sent again", () => {
  it.each([
    ["a photo", "image/jpeg", { filename: "photo.jpg", size: 10 }],
    ["a document with the legacy name", "application/pdf", { name: "a.pdf" }],
  ])("passes the turn's check with %s", (_, mediaType, fields) => {
    // Arrange
    const { parts } = toMessageDto({
      id: ID,
      role: "user",
      parts: [
        { type: "file", mediaType, url: `${STORE}/file`, ...fields },
        { type: "text", text: "What is this?" },
      ],
      createdAt: new Date(),
      modelId: null,
    });

    // Act
    const result = postRequestBodySchema.safeParse({
      id: ID,
      message: { id: ID, role: "user", parts },
      selectedChatModel: chatModelIds[0],
    });

    // Assert
    expect(result.error).toBeUndefined();
  });
});
