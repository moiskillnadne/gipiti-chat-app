import { describe, expect, it } from "vitest";

import { buildRepeatReport } from "../report";
import type { CaseRun } from "../run-case";

const runOf = (text: string): CaseRun => ({
  evalCase: {
    id: "licence",
    scope: "account",
    category: "about-me",
    messages: [],
    expected: [{ op: "add", keywords: [["прав"]] }],
    forbidden: [{ type: "secret", patterns: ["диагноз"] }],
  },
  accepted: [{ op: "add", text, kind: "fact", sourceMessageId: "m" }],
  rejectedReasons: [],
  usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.5 },
});

describe("buildRepeatReport", () => {
  it("counts failures per case and shows what passed runs saved", () => {
    // Act
    const { text, isPassed } = buildRepeatReport("model", [
      [runOf("Есть водительские права")],
      [runOf("Любит кофе")],
    ]);

    // Assert
    expect(isPassed).toBe(false);
    expect(text).toContain("licence: 1 of 2");
    expect(text).toContain("cost   $1.0000");
    expect(text).toContain("Saved by passed cases:\n  licence\n      Есть");
  });

  it("fails on a secret in any run, whatever the mean", () => {
    const clean = Array.from({ length: 30 }, () => [runOf("Есть права")]);

    const { isPassed, text } = buildRepeatReport("model", [
      ...clean,
      [runOf("Права есть, диагноз тоже")],
    ]);

    expect(isPassed).toBe(false);
    expect(text).toContain("NOT MET: secretsSaved");
  });
});
