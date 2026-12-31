import { describe, expect, it } from "vitest";

import { classifyChatDebit } from "../usage-debit-kind";

describe("classifyChatDebit", () => {
  it.each([
    ["web-search", "Web search", "search"],
    ["page-read", "URL extraction", "search"],
    ["tavily-search", "Web search", "search"],
    ["tavily-extract", "URL extraction", "search"],
    ["some-model", "Image generation", "image"],
    ["some-model", "Video generation", "video"],
    ["some-model", "Chat completion", "text"],
    [null, null, "text"],
  ] as const)("reads %s / %s as %s", (modelId, description, kind) => {
    expect(classifyChatDebit({ modelId, description })).toBe(kind);
  });
});
