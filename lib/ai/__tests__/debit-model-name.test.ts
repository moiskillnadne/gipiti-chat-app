import { describe, expect, it } from "vitest";
import { modelDisplayName } from "@/lib/ai/debit-model-name";
import { messages } from "@/lib/i18n/dictionary";
import { createTranslator } from "@/lib/i18n/format";

describe("modelDisplayName", () => {
  const resolveText = createTranslator(messages, "modelList");

  it.each([
    ["a short id", "gpt-6.1-terra", "gpt61Terra.name"],
    ["a gateway id", "openai/gpt-6.1-terra", "gpt61Terra.name"],
    ["an image model", "nano-banana-3", "nanoBanana3.name"],
    ["a gateway id several models share", "perplexity/sonar", "sonar.name"],
  ])("gives the human name for %s", (_case, modelId, nameKey) => {
    const name = modelDisplayName(modelId, resolveText);

    expect(name).toBe(resolveText(nameKey));
    expect(name).not.toBe(nameKey);
  });

  it("shows an unknown id as it is", () => {
    expect(modelDisplayName("acme/retired", resolveText)).toBe("acme/retired");
  });
});
