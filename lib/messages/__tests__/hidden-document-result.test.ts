import { describe, expect, it } from "vitest";

import { isHiddenDocumentResult } from "../hidden-document-result";

describe("isHiddenDocumentResult", () => {
  it("hides a finished call the tool sent back to be fixed", () => {
    const part = { state: "output-available", output: { needsFix: true } };

    expect(isHiddenDocumentResult(part)).toBe(true);
  });

  it.each([
    ["a finished file", { state: "output-available", output: { url: "u" } }],
    [
      "a real failure",
      { state: "output-available", output: { url: undefined } },
    ],
    ["a running call", { state: "input-streaming" }],
    ["a thrown error", { state: "output-error" }],
  ])("keeps the card of %s", (_name, part) => {
    expect(isHiddenDocumentResult(part)).toBe(false);
  });
});
