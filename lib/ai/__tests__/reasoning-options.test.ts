import { describe, expect, it } from "vitest";

import {
  type ChatModel,
  chatModels,
  getProviderOptions,
  type ThinkingSetting,
} from "../models";
import { systemPrompt } from "../prompts";

const AUTO: ThinkingSetting = { type: "effort", value: "auto" };
const GATEWAY_OPTIONS = { caching: "auto", disallowPromptTraining: true };

const openAIReasoningModels = chatModels.filter(
  (model: ChatModel) =>
    model.provider === "openai" && model.capabilities?.reasoning
);

const explicitEffortCases = openAIReasoningModels.flatMap((model) =>
  model.thinkingConfig?.type === "effort"
    ? model.thinkingConfig.values
        .filter((effort) => effort !== "auto")
        .map((effort) => ({ id: model.id, effort }))
    : []
);

describe("system prompt", () => {
  it.each(chatModels)("never asks $id to write think tags", ({ id }) => {
    const prompt = systemPrompt({ selectedChatModel: id });

    expect(prompt).not.toContain("<think");
  });
});

describe("getProviderOptions for OpenAI reasoning models", () => {
  const summaryOnly = {
    gateway: GATEWAY_OPTIONS,
    openai: { reasoningSummary: "auto" },
  };

  it.each(openAIReasoningModels)(
    "asks $id for summaries without an effort on auto",
    ({ id }) => {
      const options = getProviderOptions(id, AUTO);

      expect(options).toStrictEqual(summaryOnly);
    }
  );

  it.each(openAIReasoningModels)(
    "asks $id for summaries without an effort when there is no setting",
    ({ id }) => {
      const options = getProviderOptions(id);

      expect(options).toStrictEqual(summaryOnly);
    }
  );

  it.each(explicitEffortCases)(
    "sends the chosen effort $effort to $id",
    ({ id, effort }) => {
      const options = getProviderOptions(id, {
        type: "effort",
        value: effort,
      });

      expect(options).toStrictEqual({
        gateway: GATEWAY_OPTIONS,
        openai: { reasoningEffort: effort, reasoningSummary: "auto" },
      });
    }
  );
});

describe("getProviderOptions for other providers on auto", () => {
  it.each(["sonnet-5.5", "grok-4.7"])(
    "sends %s only the gateway options",
    (modelId) => {
      const options = getProviderOptions(modelId, AUTO);

      expect(options).toStrictEqual({ gateway: GATEWAY_OPTIONS });
    }
  );

  it("asks a Google model to include its thoughts", () => {
    const options = getProviderOptions("gemini-3.8-flash", AUTO);

    expect(options).toStrictEqual({
      gateway: GATEWAY_OPTIONS,
      google: { thinkingConfig: { includeThoughts: true } },
    });
  });
});
