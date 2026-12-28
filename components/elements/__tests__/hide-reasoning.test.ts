import { describe, expect, it } from "vitest";

import { hideReasoning } from "@/components/elements/hide-reasoning";

describe("hideReasoning", () => {
  it.each([
    ["a closed block", "<think>idea</think>answer", "answer"],
    [
      "a block with blank lines",
      "<think>\nfirst\n\nsecond\n</think>\n\nanswer",
      "\n\nanswer",
    ],
    ["an unfinished block", "<think>\nfirst\n\nsecond", ""],
    ["a block after an answer", "a\n\n<think>\nb\n\nc", "a\n\n"],
    ["two blocks", "<think>a</think>b<think>c</think>d", "bd"],
    ["a block in mid-sentence", "a <think>b\n\nc</think> d", "a  d"],
    ["other letter case", "<Think>a</THINK>b", "b"],
    ["a block holding code", "<think>\n```\nx\n```\n</think>ok", "ok"],
    ["a block after inline code", "`x`\n<think>a</think>b", "`x`\nb"],
    [
      "a block after a lone backtick",
      "a ` b\n\n<think>c</think>`",
      "a ` b\n\n`",
    ],
  ])("should cut %s", (_name, text, expected) => {
    expect(hideReasoning(text)).toBe(expected);
  });

  it.each([
    ["text without the tag", "plain **answer**"],
    ["inline code", "use the `<think>` tag\n\nmore"],
    ["inline code with two backticks", "``<think>a</think>``"],
    ["a fenced block", "```xml\n<think>a</think>\n```\n\nafter"],
    ["an unfinished fence", "~~~\n<think>\n\nstill code"],
    ["an indented block", "text\n\n    <think>\n    a"],
    ["a mention without a closing tag", "the <think> tag\n\nmore"],
    ["an escaped tag", "\\<think>a"],
    ["a longer tag name", "<thinking>a</thinking>"],
  ])("should keep %s", (_name, text) => {
    expect(hideReasoning(text)).toBe(text);
  });
});
