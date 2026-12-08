import { describe, expect, it } from "vitest";

import { splitCodeSegments } from "../split-code-segments";

describe("splitCodeSegments", () => {
  it("returns one plain piece for text without code", () => {
    expect(splitCodeSegments("Откройте настройки.")).toEqual([
      { text: "Откройте настройки.", isCode: false },
    ]);
  });

  it("marks the pieces between backticks as code", () => {
    // Act
    const segments = splitCodeSegments(
      "Вставьте ключ в `OpenAI API Key` и нажмите `Verify`."
    );

    // Assert
    expect(segments).toEqual([
      { text: "Вставьте ключ в ", isCode: false },
      { text: "OpenAI API Key", isCode: true },
      { text: " и нажмите ", isCode: false },
      { text: "Verify", isCode: true },
      { text: ".", isCode: false },
    ]);
  });

  it("drops empty pieces at the edges", () => {
    expect(splitCodeSegments("`Settings → Models`")).toEqual([
      { text: "Settings → Models", isCode: true },
    ]);
  });

  it("keeps a message with an unpaired backtick as plain text", () => {
    expect(splitCodeSegments("a ` b")).toEqual([
      { text: "a ` b", isCode: false },
    ]);
  });
});
