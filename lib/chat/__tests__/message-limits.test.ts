import { describe, expect, it } from "vitest";

import { postRequestBodySchema } from "@/app/(chat)/api/chat/schema";
import { chatModelIds } from "@/lib/ai/models";
import {
  getTooLongMessageParams,
  isChatMessageTooLong,
  MAX_CHAT_MESSAGE_LENGTH,
} from "../message-limits";

const buildBody = (text: string) => ({
  id: "6f1c1c3e-0a0b-4c5d-8e9f-0123456789ab",
  message: {
    id: "7f1c1c3e-0a0b-4c5d-8e9f-0123456789ab",
    role: "user",
    parts: [{ type: "text", text }],
  },
  selectedChatModel: chatModelIds[0],
});

describe("MAX_CHAT_MESSAGE_LENGTH", () => {
  it("is the longest text the server schema accepts", () => {
    const result = postRequestBodySchema.safeParse(
      buildBody("a".repeat(MAX_CHAT_MESSAGE_LENGTH))
    );

    expect(result.success).toBe(true);
  });

  it("is one character short of what the server schema refuses", () => {
    const result = postRequestBodySchema.safeParse(
      buildBody("a".repeat(MAX_CHAT_MESSAGE_LENGTH + 1))
    );

    expect(result.success).toBe(false);
  });

  it("flags only a text over the limit", () => {
    expect(isChatMessageTooLong("a".repeat(MAX_CHAT_MESSAGE_LENGTH))).toBe(
      false
    );
    expect(isChatMessageTooLong("a".repeat(MAX_CHAT_MESSAGE_LENGTH + 1))).toBe(
      true
    );
  });
});

describe("getTooLongMessageParams", () => {
  it("formats both numbers the Russian way", () => {
    const params = getTooLongMessageParams("a".repeat(50_001));

    expect(params.count.replace(/\s/g, " ")).toBe("50 001");
    expect(params.max.replace(/\s/g, " ")).toBe("50 000");
  });
});
