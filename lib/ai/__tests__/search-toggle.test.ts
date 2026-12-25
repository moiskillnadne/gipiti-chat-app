import { describe, expect, it } from "vitest";

import { usesSearchToggle } from "@/lib/ai/search-toggle";

describe("usesSearchToggle", () => {
  it.each([
    ["a text model with tools", "sonnet-5.6", true],
    ["a model without tools", "sonar", false],
    ["an image model", "grok-imagine-image", false],
    ["a video model", "veo-3.1", false],
  ])("is right for %s", (_name, modelId, expected) => {
    // Act
    const isUsed = usesSearchToggle(modelId);

    // Assert
    expect(isUsed).toBe(expected);
  });
});
