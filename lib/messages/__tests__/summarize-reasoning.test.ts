import { describe, expect, it } from "vitest";

import { summarizeReasoning } from "../summarize-reasoning";

describe("summarizeReasoning", () => {
  it("shows the bold heading of an OpenAI summary without its markers", () => {
    const text =
      "**Analyzing apple calculation**\n\nI need to answer this in Russian! The total is 57.8.";

    expect(summarizeReasoning(text)).toBe("Analyzing apple calculation");
  });

  it("shows the first sentence of a text without a heading", () => {
    const text = "The user asks\nabout sales. I should search.";

    expect(summarizeReasoning(text)).toBe("The user asks about sales.");
  });

  it("removes bold markers inside the first sentence", () => {
    const text = "**Sales** grew by 18%. Now the maths.";

    expect(summarizeReasoning(text)).toBe("Sales grew by 18%.");
  });

  it("keeps multiplication and an unfinished bold marker as they are", () => {
    expect(summarizeReasoning("17 * 1.4 * 2 is 47.6")).toBe(
      "17 * 1.4 * 2 is 47.6"
    );
    expect(summarizeReasoning("**Analyzing")).toBe("**Analyzing");
  });

  it("cuts a long line to 160 characters", () => {
    const summary = summarizeReasoning("a".repeat(300));

    expect(summary).toHaveLength(160);
    expect(summary.endsWith("…")).toBe(true);
  });

  it("returns an empty string for blank text", () => {
    expect(summarizeReasoning(" \n ")).toBe("");
  });
});
