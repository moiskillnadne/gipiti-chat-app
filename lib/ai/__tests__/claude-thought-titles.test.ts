import { describe, expect, it } from "vitest";
import {
  CLAUDE_THOUGHT_TITLE_MODEL_IDS,
  hasClaudeThoughtTitles,
} from "@/lib/ai/claude-thought-titles";

describe("claude thought titles", () => {
  it("lists exactly the nine models that think by default", () => {
    expect(CLAUDE_THOUGHT_TITLE_MODEL_IDS).toEqual([
      "fable-5.2",
      "fable-5.1",
      "opus-5.6",
      "opus-5.5",
      "opus-5",
      "sonnet-5.6",
      "sonnet-5.5",
      "sonnet-5",
      "haiku-5.5",
    ]);
  });

  it.each(["opus-4.8", "sonnet-4.6", "haiku-4.5"])(
    "excludes %s, where asking would raise the price or fail",
    (modelId) => {
      expect(hasClaudeThoughtTitles(modelId)).toBe(false);
    }
  );

  it("accepts a listed model and rejects another provider's", () => {
    expect(hasClaudeThoughtTitles("sonnet-5.5")).toBe(true);
    expect(hasClaudeThoughtTitles("gpt-5.5")).toBe(false);
  });
});
