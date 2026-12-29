import { describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/lib/types";
import { ensureMessageHasTextPart } from "../message-validator";

const context = {
  modelId: "test-model",
  stepCount: 1,
  stepLimit: 5,
  emptyAnswerFallback: "ПУСТОЙ ОТВЕТ",
  imageReadyFallback: "КАРТИНКА",
};

const buildAssistantMessage = (parts: unknown[]): ChatMessage =>
  ({ id: "m1", role: "assistant", parts }) as unknown as ChatMessage;

describe("ensureMessageHasTextPart", () => {
  it("appends the fallback passed in when only reasoning exists", () => {
    const result = ensureMessageHasTextPart(
      buildAssistantMessage([{ type: "reasoning", text: "thinking" }]),
      context
    );

    expect(result.parts.at(-1)).toEqual({ type: "text", text: "ПУСТОЙ ОТВЕТ" });
  });

  it("uses the image fallback when the message has a file part", () => {
    const result = ensureMessageHasTextPart(
      buildAssistantMessage([
        { type: "reasoning", text: "thinking" },
        { type: "file", mediaType: "image/png", url: "https://x.test/a.png" },
      ]),
      context
    );

    expect(result.parts.at(-1)).toEqual({ type: "text", text: "КАРТИНКА" });
  });

  it("leaves a message that already has text alone", () => {
    const message = buildAssistantMessage([
      { type: "reasoning", text: "thinking" },
      { type: "text", text: "answer" },
    ]);

    expect(ensureMessageHasTextPart(message, context)).toBe(message);
  });

  const askUserPart = (questions: unknown[]) => ({
    type: "tool-askUser",
    toolCallId: "call-1",
    state: "output-available",
    input: { questions },
    output: { status: "shown" },
  });

  it("adds no text and warns nothing for an answer made of questions", () => {
    // Arrange
    const warn = vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const message = buildAssistantMessage([
      { type: "reasoning", text: "thinking" },
      askUserPart([
        { question: "Q", options: [{ label: "a" }, { label: "b" }] },
      ]),
    ]);

    // Act
    const result = ensureMessageHasTextPart(message, context);

    // Assert
    expect(result).toBe(message);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("still adds the fallback when the questions are not valid", () => {
    // Arrange
    vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const message = buildAssistantMessage([
      { type: "reasoning", text: "thinking" },
      askUserPart([]),
    ]);

    // Act
    const result = ensureMessageHasTextPart(message, context);

    // Assert
    expect(result.parts.at(-1)).toEqual({ type: "text", text: "ПУСТОЙ ОТВЕТ" });
  });
});
