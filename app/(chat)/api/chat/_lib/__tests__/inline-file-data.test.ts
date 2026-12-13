import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";

import { hasInlineFileData } from "../inline-file-data";

const withFile = (data: unknown): ModelMessage[] => [
  {
    role: "user",
    content: [
      { type: "text", text: "hi" },
      { type: "file", mediaType: "image/png", data } as never,
    ],
  },
];

describe("hasInlineFileData", () => {
  it("is true for bytes sent inline", () => {
    expect(
      hasInlineFileData(withFile({ type: "data", data: new Uint8Array(2) }))
    ).toBe(true);
  });

  it("is false for a file sent by URL", () => {
    expect(
      hasInlineFileData(
        withFile({ type: "url", url: new URL("https://example.com/a.png") })
      )
    ).toBe(false);
  });

  it("is false for text-only messages", () => {
    expect(hasInlineFileData([{ role: "user", content: "hi" }])).toBe(false);
  });
});
