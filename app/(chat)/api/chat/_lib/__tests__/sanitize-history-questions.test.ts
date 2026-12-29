import { describe, expect, it, vi } from "vitest";

import { sanitizeHistory } from "@/app/(chat)/api/chat/_lib/prepare-chat-turn";
import type { ChatMessage } from "@/lib/types";

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/connection", () => ({ db: {} }));

const askPart = {
  type: "tool-askUser",
  toolCallId: "call-1",
  state: "output-available",
  input: {
    questions: [{ question: "Q", options: [{ label: "a" }, { label: "b" }] }],
  },
  output: { status: "shown", note: "n" },
} as ChatMessage["parts"][number];

describe("sanitizeHistory and a question card", () => {
  it("drops the reasoning of an answer made of questions, with no text", () => {
    // Arrange
    const answer: ChatMessage = {
      id: "a1",
      role: "assistant",
      parts: [{ type: "reasoning", text: "hm" }, askPart],
    };

    // Act
    const [sanitized] = sanitizeHistory([answer]);

    // Assert
    expect(sanitized.parts).toEqual([askPart]);
  });
});
