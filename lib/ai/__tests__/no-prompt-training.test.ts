import { generateText } from "ai";
import { describe, expect, it, vi } from "vitest";

import { generateTitleFromUserMessage } from "../generate-chat-title";
import { type ChatModel, chatModels, getProviderOptions } from "../models";

vi.mock("ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("ai")>()),
  generateText: vi.fn(async () => ({ text: "Заголовок" })),
}));
vi.mock("@/lib/ai/providers", () => ({
  myProvider: { languageModel: vi.fn(() => "model") },
}));

const textModels = chatModels.filter(
  (model: ChatModel) =>
    !(
      model.capabilities?.imageGeneration || model.capabilities?.videoGeneration
    )
);

const thinkingCases = textModels.flatMap(({ id, thinkingConfig }) => {
  if (thinkingConfig?.type !== "effort") {
    return [{ id, setting: undefined }];
  }

  return [
    { id, setting: undefined },
    ...thinkingConfig.values.map((value) => ({
      id,
      setting: { type: "effort" as const, value: String(value) },
    })),
  ];
});

describe("no training on prompts", () => {
  it.each(thinkingCases)(
    "is asked for $id with thinking $setting.value",
    ({ id, setting }) => {
      const options = getProviderOptions(id, setting);

      expect(options.gateway).toStrictEqual({
        caching: "auto",
        disallowPromptTraining: true,
      });
    }
  );

  it("is asked for the chat title, the fallback models included", async () => {
    // Act
    await generateTitleFromUserMessage({
      message: {
        id: "message-1",
        role: "user",
        parts: [{ type: "text", text: "Привет" }],
      },
    });

    // Assert
    expect(vi.mocked(generateText).mock.calls[0]?.[0]).toMatchObject({
      providerOptions: {
        gateway: {
          disallowPromptTraining: true,
          models: ["openai/gpt-5.4-nano", "anthropic/claude-haiku-4.5"],
        },
      },
    });
  });

  // Image and video models send their own options; some have no such host.
  it("is not part of any model's own provider options", () => {
    const withGatewayOptions = chatModels.filter(
      (model: ChatModel) => model.providerOptions?.gateway
    );

    expect(withGatewayOptions).toEqual([]);
  });
});
