import { describe, expect, it } from "vitest";
import { chatModels, isCertainlyNonReasoningModel } from "../models";

describe("isCertainlyNonReasoningModel", () => {
  it("is true for the Sonar text models, which stream no reasoning", () => {
    expect(isCertainlyNonReasoningModel("sonar")).toBe(true);
    expect(isCertainlyNonReasoningModel("sonar-pro")).toBe(true);
  });

  it("is false for a model with a reasoning capability or thinking config", () => {
    expect(isCertainlyNonReasoningModel("sonar-reasoning-pro")).toBe(false);
    expect(isCertainlyNonReasoningModel("gpt-6-luna")).toBe(false);
  });

  it("is false for an unknown id", () => {
    expect(isCertainlyNonReasoningModel("no-such-model")).toBe(false);
  });

  it("is false for every model that reasons or has a thinking config", () => {
    const reasoning = chatModels.filter(
      (model) => model.capabilities?.reasoning || model.thinkingConfig
    );

    expect(reasoning.length).toBeGreaterThan(0);
    for (const model of reasoning) {
      expect(isCertainlyNonReasoningModel(model.id)).toBe(false);
    }
  });
});
