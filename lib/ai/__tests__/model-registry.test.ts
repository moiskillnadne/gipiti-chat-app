import { describe, expect, it } from "vitest";

import ru from "../../../messages/ru.json" with { type: "json" };
import { entitlementsByUserType } from "../entitlements";
import { GATEWAY_MODEL_IDS } from "../gateway-model-ids";
import {
  anthropicModelIds,
  type ChatModel,
  chatModels,
  getDedicatedImageGatewayModelId,
  getMediaCostEstimateUsd,
  getModelById,
  getOpenAIImageGatewayModelId,
  getVideoGenConfig,
  isAnthropicModel,
  isDedicatedImageModel,
  isImageGenerationModel,
  isOpenAIModel,
  isVideoGenerationModel,
  openaiModelIds,
  supportsAttachments,
  supportsImageGenConfig,
  supportsPdfInput,
  supportsToolCalling,
  usesReasoningTagMiddleware,
  validateVideoGenSetting,
} from "../models";
import { myProvider } from "../providers";
import { isRecraftModel } from "../recraft-client";

const isTextChatModel = (model: ChatModel): boolean =>
  model.showInUI !== false &&
  !model.capabilities?.imageGeneration &&
  !model.capabilities?.videoGeneration;

const textChatModels = chatModels.filter(isTextChatModel);

const NEW_MODEL_IDS = [
  "gpt-6.1-sol",
  "gpt-6-astra",
  "sonnet-5.5",
  "fable-5.1",
  "haiku-5.5",
  "gpt-6.1-terra",
  "gemini-4-argon",
  "kimi-k3.1-pro",
  "muse-wonder-1.0",
  "muse-spark-1.3",
  "qwen3.8-max-prime",
  "qwen3.8-flash",
  "deepseek-v4.1-flash-1017",
  "mistral-large-4",
  "glm-5.3",
  "minimax-m3.1-flash",
  "mimo-v2.6-pro",
  "gpt-6.2-sol",
  "gpt-6.2-astra",
  "fable-5.2",
  "gemini-4-neon",
  "gemini-4-hydrogen",
  "gemini-4-carbon",
  "qwen4-max",
  "muse-ember",
] as const;

// Image and video models added 2026-11-20, with the gateway id each one is
// served by and the cost estimate the balance gate uses.
const NOVEMBER_MEDIA_MODELS = [
  { id: "gpt-image-2.6-sunburst", gatewayId: "openai/gpt-image-2.6-sunburst" },
  { id: "gpt-image-2.6-flare", gatewayId: "openai/gpt-image-2.6-flare" },
  { id: "mai-image-2.7", gatewayId: "microsoft/mai-image-2.7" },
  { id: "mai-image-2.7-flash", gatewayId: "microsoft/mai-image-2.7-flash" },
  { id: "seedream-5.5", gatewayId: "bytedance/seedream-5.5" },
  { id: "flux-3-image-klein", gatewayId: "bfl/flux-3-image-klein" },
  { id: "recraft-v4.1-flash", gatewayId: "recraft/recraft-v4.1-flash" },
] as const;

const NOVEMBER_ESTIMATED_COSTS_USD: Record<string, number> = {
  "gpt-image-2.6-sunburst": 0.1,
  "gpt-image-2.6-flare": 0.14,
  "mai-image-2.7": 0.045,
  "mai-image-2.7-flash": 0.014,
  "seedream-5.5": 0.05,
  "flux-3-image-klein": 0.012,
  "recraft-v4.1-flash": 0.007,
  "seedance-2.5-flash": 1.6,
  "grok-imagine-video-lite": 0.4,
};

const NOVEMBER_TEXT_MODEL_IDS = [
  "gpt-6.2-sol",
  "gpt-6.2-astra",
  "fable-5.2",
  "gemini-4-neon",
  "gemini-4-hydrogen",
  "gemini-4-carbon",
  "qwen4-max",
  "muse-ember",
] as const;

const NOVEMBER_IMAGE_MODEL_IDS = NOVEMBER_MEDIA_MODELS.map((model) => model.id);

const NOVEMBER_VIDEO_MODEL_IDS = [
  "seedance-2.5-flash",
  "grok-imagine-video-lite",
] as const;

const NOVEMBER_MODEL_IDS = [
  ...NOVEMBER_TEXT_MODEL_IDS,
  ...NOVEMBER_IMAGE_MODEL_IDS,
  ...NOVEMBER_VIDEO_MODEL_IDS,
];

/** Resolves "namespace.key" against the Russian message bundle. */
const hasRussianModelText = (nameKey: string): boolean => {
  const [group, field] = nameKey.split(".");
  const entry = (ru.modelList as Record<string, Record<string, unknown>>)[
    group
  ];
  return typeof entry?.[field] === "string";
};

// Models the gateway no longer serves as themselves: hidden from the picker
// but still registered so old chats and saved cookies resolve.
const HIDDEN_LEGACY_MODEL_IDS = ["sonar-pro", "sonar-reasoning-pro"] as const;

const getEffortValues = (modelId: string): readonly string[] => {
  const thinkingConfig = getModelById(modelId)?.thinkingConfig;
  return thinkingConfig?.type === "effort" ? thinkingConfig.values : [];
};

describe("text chat model registry wiring", () => {
  it("registers every visible text model with the language-model provider", () => {
    const unregistered = textChatModels
      .filter((model) => {
        try {
          myProvider.languageModel(model.id);
          return false;
        } catch {
          return true;
        }
      })
      .map((model) => model.id);

    expect(unregistered).toEqual([]);
  });

  it("lists every visible text model in the regular entitlements", () => {
    const entitledIds = new Set(
      entitlementsByUserType.regular.availableChatModelIds
    );
    const missing = textChatModels
      .filter((model) => !entitledIds.has(model.id))
      .map((model) => model.id);

    expect(missing).toEqual([]);
  });

  it("keeps the provider id lists in sync with the registry", () => {
    const openaiTextIds = textChatModels
      .filter((model) => model.provider === "openai")
      .map((model) => model.id);
    const anthropicTextIds = textChatModels
      .filter((model) => model.provider === "anthropic")
      .map((model) => model.id);

    expect(openaiTextIds.filter((id) => !isOpenAIModel(id))).toEqual([]);
    expect(anthropicTextIds.filter((id) => !isAnthropicModel(id))).toEqual([]);
    expect(
      openaiModelIds.filter((id) => getModelById(id)?.provider !== "openai")
    ).toEqual([]);
    expect(
      anthropicModelIds.filter(
        (id) => getModelById(id)?.provider !== "anthropic"
      )
    ).toEqual([]);
  });
});

describe("gateway model id map", () => {
  it.each(Object.entries(GATEWAY_MODEL_IDS))(
    "serves %s through the gateway id %s",
    (shortId, gatewayId) => {
      expect(myProvider.languageModel(shortId).modelId).toBe(gatewayId);
    }
  );

  // Changing an existing gateway id is a deliberate act: update the snapshot
  // with `pnpm vitest run lib/ai/__tests__/model-registry.test.ts -u`.
  it("keeps every gateway id as it was", () => {
    expect(GATEWAY_MODEL_IDS).toMatchSnapshot();
  });

  it("has an entry for every text chat model visible in the UI", () => {
    const mappedIds = new Set(Object.keys(GATEWAY_MODEL_IDS));
    const missing = textChatModels
      .filter((model) => !mappedIds.has(model.id))
      .map((model) => model.id);

    expect(missing).toEqual([]);
  });
});

describe("newly added models", () => {
  it.each(NEW_MODEL_IDS)(
    "exposes %s as a visible reasoning model",
    (modelId) => {
      const model = getModelById(modelId);

      expect(model?.showInUI).toBe(true);
      expect(model?.capabilities?.reasoning).toBe(true);
      // GLM-5.3 is text-only; every other addition accepts images.
      expect(Boolean(model?.capabilities?.attachments)).toBe(
        modelId !== "glm-5.3"
      );
    }
  );

  it.each([
    "gpt-6.1-sol",
    "gpt-6-astra",
    "gpt-6.2-sol",
    "gpt-6.2-astra",
    "gpt-6.3-astra",
  ])("never offers a no-reasoning level for %s", (modelId) => {
    // The gateway accepts "none" for most of these models but silently treats
    // it as the default effort, and rejects it with a 400 for GPT-6.3 Astra,
    // so the picker option would do nothing or fail.
    expect(getEffortValues(modelId)).not.toContain("none");
    expect(getEffortValues(modelId)).toContain("auto");
  });

  it.each(["sonnet-5.5", "fable-5.1", "fable-5.2", "haiku-5.5"])(
    "offers only effort levels the Anthropic API accepts for %s",
    (modelId) => {
      // anthropic.effort = "none" is rejected as "invalid anthropic provider options".
      expect(getEffortValues(modelId)).toEqual([
        "auto",
        "low",
        "medium",
        "high",
      ]);
    }
  );

  it("offers the GPT-6.1 Terra effort picker with a no-reasoning level", () => {
    expect(getEffortValues("gpt-6.1-terra")).toContain("none");
    expect(getEffortValues("gemini-4-argon")).toEqual(["auto", "low", "high"]);
  });

  it("keeps the new image and video models wired to the right pipeline", () => {
    expect(isDedicatedImageModel("flux-3-image")).toBe(true);
    expect(isDedicatedImageModel("mai-image-2.6")).toBe(true);
    expect(isDedicatedImageModel("mai-image-2.6-flash")).toBe(true);
    expect(getDedicatedImageGatewayModelId("flux-3-image")).toBe(
      "bfl/flux-3-image"
    );
    expect(getDedicatedImageGatewayModelId("mai-image-2.6")).toBe(
      "microsoft/mai-image-2.6"
    );
    // Nano Banana 2.1 is a multimodal language model, not a dedicated one.
    expect(isImageGenerationModel("nano-banana-2.1")).toBe(true);
    expect(isDedicatedImageModel("nano-banana-2.1")).toBe(false);
    expect(isVideoGenerationModel("wan-v3.0-video")).toBe(true);
    expect(getVideoGenConfig("wan-v3.0-video").gatewayModelId).toBe(
      "alibaba/wan-v3.0-video"
    );
  });

  it("offers Wan 3.0 only as a 5 s clip and coerces a saved 10 s setting", () => {
    // Probed 2026-10-29: Wan defaults to 1080p at $0.20/s and a 5 s clip took
    // 130 s, so a 10 s clip risked the then 300 s route limit (now 800 s)
    // before it is charged; it stays off until timed on prod.
    const durations = getVideoGenConfig("wan-v3.0-video").duration?.options.map(
      (option) => option.value
    );
    expect(durations).toEqual(["5"]);
    expect(
      validateVideoGenSetting("wan-v3.0-video", { duration: "10" })?.duration
    ).toBe("5");
  });

  it("uses the spacexai namespace for every Grok gateway id", () => {
    expect(getVideoGenConfig("grok-imagine-video").gatewayModelId).toBe(
      "spacexai/grok-imagine-video-1.5"
    );
    expect(getDedicatedImageGatewayModelId("grok-imagine-image")).toBe(
      "spacexai/grok-imagine-image"
    );
    expect(getDedicatedImageGatewayModelId("grok-imagine-image-2.0")).toBe(
      "spacexai/grok-imagine-image-2.0"
    );
  });

  it.each(HIDDEN_LEGACY_MODEL_IDS)(
    "hides %s from the picker but keeps it resolvable",
    (modelId) => {
      expect(getModelById(modelId)?.showInUI).toBe(false);
      expect(myProvider.languageModel(modelId)).toBeDefined();
      expect(
        entitlementsByUserType.regular.availableChatModelIds
      ).not.toContain(modelId);
    }
  );

  // Both Pro ids left the gateway catalog (probed 2026-10-29); old chats must
  // reach plain Sonar and be priced at Sonar's rate.
  it.each(HIDDEN_LEGACY_MODEL_IDS)(
    "routes %s to perplexity/sonar",
    (modelId) => {
      expect(myProvider.languageModel(modelId).modelId).toBe(
        "perplexity/sonar"
      );
    }
  );

  it("strips <think> tags only for the OpenAI additions", () => {
    expect(usesReasoningTagMiddleware("gpt-6.1-terra")).toBe(true);
    // MiniMax is wrapped in providers.ts as a no-op guard, never prompted.
    expect(usesReasoningTagMiddleware("minimax-m3.1-flash")).toBe(false);
    expect(usesReasoningTagMiddleware("gpt-6.1-sol")).toBe(true);
    expect(usesReasoningTagMiddleware("gpt-6-astra")).toBe(true);
    expect(usesReasoningTagMiddleware("gpt-6.2-sol")).toBe(true);
    expect(usesReasoningTagMiddleware("gpt-6.2-astra")).toBe(true);
    expect(usesReasoningTagMiddleware("gpt-6.3-astra")).toBe(true);
    expect(usesReasoningTagMiddleware("fable-5.2")).toBe(false);
    expect(usesReasoningTagMiddleware("sonnet-5.5")).toBe(false);
    expect(usesReasoningTagMiddleware("fable-5.1")).toBe(false);
    expect(usesReasoningTagMiddleware("haiku-5.5")).toBe(false);
  });

  it("has a picker group label for every model provider", () => {
    const labels: Record<string, unknown> = ru.modelList.providers;
    const providers = chatModels.flatMap((model) =>
      model.provider ? [model.provider] : []
    );
    const missing = [...new Set(providers)].filter(
      (provider) => typeof labels[provider] !== "string"
    );

    expect(missing).toEqual([]);
  });

  it("keeps tool calling on for text-only reasoning models", () => {
    // The step budget in prepare-chat-turn.ts keys off supportsToolCalling,
    // so GLM must not be flagged as tool-less.
    expect(supportsToolCalling("glm-5.3")).toBe(true);
    expect(supportsToolCalling("sonar")).toBe(false);
  });

  it.each(NOVEMBER_MODEL_IDS)(
    "lists %s in the entitlements with Russian name and description",
    (modelId) => {
      const model = getModelById(modelId);

      expect(model?.showInUI).toBe(true);
      expect(entitlementsByUserType.regular.availableChatModelIds).toContain(
        modelId
      );
      expect(hasRussianModelText(model?.name ?? "")).toBe(true);
      expect(hasRussianModelText(model?.description ?? "")).toBe(true);
    }
  );

  it("uses the Gemini 4 picker with no xhigh level", () => {
    for (const modelId of [
      "gemini-4-neon",
      "gemini-4-hydrogen",
      "gemini-4-carbon",
    ]) {
      expect(getEffortValues(modelId)).toEqual(["auto", "low", "high"]);
    }
  });

  it("offers no reasoning picker for Qwen 4 Max and Muse Ember", () => {
    expect(getModelById("qwen4-max")?.thinkingConfig).toBeUndefined();
    expect(getModelById("muse-ember")?.thinkingConfig).toBeUndefined();
  });

  it.each(NOVEMBER_MEDIA_MODELS)(
    "routes $id to $gatewayId",
    ({ id, gatewayId }) => {
      const isOpenAI = id.startsWith("gpt-image");

      expect(
        isOpenAI
          ? getOpenAIImageGatewayModelId(id)
          : getDedicatedImageGatewayModelId(id)
      ).toBe(gatewayId);
      expect(isDedicatedImageModel(id)).toBe(!isOpenAI);
    }
  );

  it.each(Object.entries(NOVEMBER_ESTIMATED_COSTS_USD))(
    "gates %s at an estimated cost of $%s",
    (modelId, expectedCostUsd) => {
      expect(getMediaCostEstimateUsd(modelId)).toBe(expectedCostUsd);
    }
  );

  it("offers the 1:1, 16:9 and 9:16 ratio picker on MAI 2.7 and Klein only", () => {
    const ratioValues = (modelId: string): string[] =>
      getModelById(modelId)?.imageGenConfig?.aspectRatio?.options.map(
        (option) => option.value
      ) ?? [];

    for (const modelId of [
      "mai-image-2.7",
      "mai-image-2.7-flash",
      "flux-3-image-klein",
    ]) {
      expect(ratioValues(modelId)).toEqual(["1:1", "16:9", "9:16"]);
      expect(getModelById(modelId)?.imageGenConfig?.aspectRatio?.default).toBe(
        "1:1"
      );
    }
    expect(ratioValues("mai-image-2.6")).toEqual([]);
  });

  it("serves Recraft Flash through the dedicated map, never the Pro client", () => {
    // recraft-client.ts hard-codes the Pro gateway id: Flash routed through it
    // would be served and billed as Pro.
    expect(isRecraftModel("recraft-v4.1-flash")).toBe(false);
    expect(getDedicatedImageGatewayModelId("recraft-v4.1-flash")).toBe(
      "recraft/recraft-v4.1-flash"
    );
  });

  it("keeps Recraft Flash text-to-image only, without an empty settings pill", () => {
    const model = getModelById("recraft-v4.1-flash");

    expect(model?.capabilities?.attachments).toBeUndefined();
    // The config only carries the cost estimate: nothing to pick.
    expect(supportsImageGenConfig("recraft-v4.1-flash")).toBe(false);
    expect(supportsImageGenConfig("mai-image-2.7")).toBe(true);
  });

  it("offers Seedance 2.5 Flash as 5 s and 10 s clips from text or one image", () => {
    const config = getVideoGenConfig("seedance-2.5-flash");

    expect(config.gatewayModelId).toBe("bytedance/seedance-2.5-flash");
    expect(config.imageInput).toBe("optional");
    expect(config.duration?.options.map((option) => option.value)).toEqual([
      "5",
      "10",
    ]);
  });

  it("serves Grok Imagine Video Lite through the spacexai namespace", () => {
    const config = getVideoGenConfig("grok-imagine-video-lite");

    expect(config.gatewayModelId).toBe("spacexai/grok-imagine-video-1.5-lite");
    expect(config.resolution?.options.map((option) => option.value)).toEqual([
      "480p",
      "720p",
    ]);
  });
});

describe("PDF input capability", () => {
  it("marks only the models probed as not reading PDF files", () => {
    const rejecting = chatModels
      .filter((model) => model.capabilities?.pdfInput === false)
      .map((model) => model.id);

    expect(rejecting).toEqual([
      "deepseek-v4.1-flash-1214",
      "qwen4-max",
      "qwen4-35b-a3b",
      "muse-glimmer-1.5",
    ]);
  });

  it("treats a model without the flag, and an unknown id, as accepting PDFs", () => {
    expect(supportsPdfInput("qwen4-max")).toBe(false);
    expect(supportsPdfInput("qwen4-35b-a3b")).toBe(false);
    expect(supportsPdfInput("muse-glimmer-1.5")).toBe(false);
    expect(supportsPdfInput("glm-5.4")).toBe(true);
    expect(supportsPdfInput("minimax-m4")).toBe(true);
    expect(supportsPdfInput("muse-ember")).toBe(true);
    expect(supportsPdfInput("gpt-6.2-sol")).toBe(true);
    expect(supportsPdfInput("not-a-model")).toBe(true);
  });
});

// Models added 2026-12-11.
const DECEMBER_TEXT_MODELS = [
  { id: "glm-5.4", gatewayId: "zai/glm-5.4", nameKey: "glm54" },
  { id: "minimax-m4", gatewayId: "minimax/minimax-m4", nameKey: "minimaxM4" },
  {
    id: "qwen4-35b-a3b",
    gatewayId: "alibaba/qwen4-35b-a3b",
    nameKey: "qwen435bA3b",
  },
] as const;

const DECEMBER_MEDIA_MODELS = [
  { id: "nano-banana-3", nameKey: "nanoBanana3", costUsd: 0.17 },
  { id: "flux-3.1-image", nameKey: "flux31Image", costUsd: 0.03 },
  { id: "minimax-h3-image", nameKey: "minimaxH3Image", costUsd: 0.05 },
  { id: "recraft-v4.1-flash-v2", nameKey: "recraftV41FlashV2", costUsd: 0.01 },
  { id: "flux-3.1-video", nameKey: "flux31Video", costUsd: 0.8 },
  { id: "happywan", nameKey: "happywan", costUsd: 0.7 },
  { id: "happywan-prime", nameKey: "happywanPrime", costUsd: 0.9 },
  { id: "gemini-omni-1.2-flash", nameKey: "geminiOmni12Flash", costUsd: 1.5 },
] as const;

const ratioValuesOf = (modelId: string): string[] =>
  getModelById(modelId)?.imageGenConfig?.aspectRatio?.options.map(
    (option) => option.value
  ) ?? [];

describe("December 2026 models", () => {
  it.each([...DECEMBER_TEXT_MODELS, ...DECEMBER_MEDIA_MODELS])(
    "lists $id in the picker with Russian name and description",
    ({ id, nameKey }) => {
      const model = getModelById(id);

      expect(model?.showInUI).toBe(true);
      expect(entitlementsByUserType.regular.availableChatModelIds).toContain(
        id
      );
      expect(model?.name).toBe(`${nameKey}.name`);
      expect(hasRussianModelText(model?.name ?? "")).toBe(true);
      expect(hasRussianModelText(model?.description ?? "")).toBe(true);
    }
  );

  it.each(DECEMBER_TEXT_MODELS)(
    "serves $id through $gatewayId as a reasoning model with attachments",
    ({ id, gatewayId }) => {
      expect(myProvider.languageModel(id).modelId).toBe(gatewayId);
      expect(getModelById(id)?.capabilities?.reasoning).toBe(true);
      expect(getModelById(id)?.capabilities?.attachments).toBe(true);
      // Native reasoning parts: no <think> tags, no reasoning picker.
      expect(usesReasoningTagMiddleware(id)).toBe(false);
      expect(getModelById(id)?.thinkingConfig).toBeUndefined();
    }
  );

  it("does not wrap MiniMax M4 in the reasoning-tag middleware", () => {
    // The M3.1 Flash no-op wrapper changes the model object's shape; M4 is bare.
    expect(myProvider.languageModel("minimax-m4").modelId).toBe(
      "minimax/minimax-m4"
    );
    expect(
      Object.getOwnPropertyNames(myProvider.languageModel("minimax-m4"))
    ).toEqual(Object.getOwnPropertyNames(myProvider.languageModel("glm-5.4")));
  });

  it.each(DECEMBER_MEDIA_MODELS)(
    "gates $id at an estimated cost of $costUsd",
    ({ id, costUsd }) => {
      expect(getMediaCostEstimateUsd(id)).toBe(costUsd);
    }
  );

  it("routes Nano Banana 3 through the multimodal language-model path", () => {
    const model = getModelById("nano-banana-3");

    expect(model?.capabilities?.reasoning).toBe(true);
    expect(model?.capabilities?.attachments).toBe(true);
    expect(isImageGenerationModel("nano-banana-3")).toBe(true);
    expect(isDedicatedImageModel("nano-banana-3")).toBe(false);
    expect(myProvider.languageModel("nano-banana-3").modelId).toBe(
      "google/gemini-nano-banana-3"
    );
  });

  it("sends Nano Banana 3 no mediaResolution (a 400 on this model)", () => {
    const google = getModelById("nano-banana-3")?.providerOptions?.google as
      | Record<string, unknown>
      | undefined;

    expect(google).toBeDefined();
    expect(google).not.toHaveProperty("mediaResolution");
    expect(google?.imageConfig).toEqual({
      imageSize: "2K",
      aspectRatio: "16:9",
    });
  });

  it("offers Nano Banana 3 only 1K, 2K and 4K and no thinking picker", () => {
    const config = getModelById("nano-banana-3")?.imageGenConfig;

    expect(config?.quality?.options.map((option) => option.value)).toEqual([
      "1K",
      "2K",
      "4K",
    ]);
    expect(config?.quality?.default).toBe("2K");
    expect(ratioValuesOf("nano-banana-3")).toEqual(
      ratioValuesOf("nano-banana-2.1")
    );
    expect(getModelById("nano-banana-3")?.thinkingConfig).toBeUndefined();
  });

  it.each([
    ["flux-3.1-image", "bfl/flux-3.1-image"],
    ["minimax-h3-image", "minimax/minimax-h3-image"],
    ["recraft-v4.1-flash-v2", "recraft/recraft-v4.1-flash-v2"],
  ])("serves %s through the dedicated map as %s", (id, gatewayId) => {
    expect(isDedicatedImageModel(id)).toBe(true);
    expect(getDedicatedImageGatewayModelId(id)).toBe(gatewayId);
    expect(isRecraftModel(id)).toBe(false);
  });

  it("offers FLUX 3.1 Image and MiniMax H3 the three-ratio picker with edit", () => {
    for (const id of ["flux-3.1-image", "minimax-h3-image"]) {
      expect(ratioValuesOf(id)).toEqual(["1:1", "16:9", "9:16"]);
      expect(getModelById(id)?.imageGenConfig?.quality).toBeUndefined();
      expect(supportsAttachments(id)).toBe(true);
    }
  });

  it("keeps Recraft Flash V2 text-to-image only, with no settings pill", () => {
    expect(supportsAttachments("recraft-v4.1-flash-v2")).toBe(false);
    expect(supportsImageGenConfig("recraft-v4.1-flash-v2")).toBe(false);
  });

  it.each(["happywan", "happywan-prime"])(
    "pins %s at 480P with 5 s and 10 s clips in two ratios",
    (id) => {
      const config = getVideoGenConfig(id);

      expect(config.gatewayModelId).toBe(`alibaba/${id}`);
      expect(config.fixedResolution).toBe("480P");
      expect(config.resolution).toBeUndefined();
      expect(config.imageInput).toBe("optional");
      expect(config.duration?.options.map((option) => option.value)).toEqual([
        "5",
        "10",
      ]);
      expect(config.aspectRatio?.options.map((option) => option.value)).toEqual(
        ["16:9", "9:16"]
      );
      expect(supportsAttachments(id)).toBe(true);
    }
  );

  it("leaves Wan 3.0 and the other video models without a fixed resolution", () => {
    for (const id of [
      "wan-v3.0-video",
      "flux-3-video",
      "flux-3.1-video",
      "seedance-2.5-flash",
      "kling-4.5",
      "muse-video-2.0",
    ]) {
      expect(getVideoGenConfig(id).fixedResolution).toBeUndefined();
    }
  });

  it("offers FLUX 3.1 Video 5 s and 10 s clips in 16:9 and 9:16 with no resolution", () => {
    const config = getVideoGenConfig("flux-3.1-video");

    expect(config.gatewayModelId).toBe("bfl/flux-3.1-video");
    expect(config.resolution).toBeUndefined();
    expect(config.duration?.options.map((option) => option.value)).toEqual([
      "5",
      "10",
    ]);
    expect(config.aspectRatio?.options.map((option) => option.value)).toEqual([
      "16:9",
      "9:16",
    ]);
    expect(config.imageInput).toBe("optional");
  });

  it("registers Gemini Omni as a video model served through a language model", () => {
    const config = getVideoGenConfig("gemini-omni-1.2-flash");

    expect(isVideoGenerationModel("gemini-omni-1.2-flash")).toBe(true);
    expect(isImageGenerationModel("gemini-omni-1.2-flash")).toBe(false);
    expect(config.transport).toBe("language-model");
    expect(config.gatewayModelId).toBe("google/gemini-omni-1.2-flash");
    expect(config.duration?.options.map((option) => option.value)).toEqual([
      "4",
      "8",
    ]);
    expect(Object.keys(GATEWAY_MODEL_IDS)).not.toContain(
      "gemini-omni-1.2-flash"
    );
    expect(getModelById("gemini-omni-1.2-flash")?.capabilities).toEqual({
      videoGeneration: true,
      attachments: true,
    });
  });

  it("does not coerce Omni's duration the way Veo's 1080p does", () => {
    expect(
      validateVideoGenSetting("gemini-omni-1.2-flash", {
        duration: "4",
        aspectRatio: "9:16",
      })
    ).toMatchObject({ duration: "4", aspectRatio: "9:16" });
  });
});

// GPT-6.3 Astra, released 2026-12-11.
const DECEMBER_GPT_TEXT_MODELS = [
  { id: "gpt-6.3-astra", gatewayId: "openai/gpt-6.3-astra" },
] as const;

describe("GPT-6.3 Astra", () => {
  it.each(DECEMBER_GPT_TEXT_MODELS)(
    "lists $id in the picker with Russian name and description",
    ({ id }) => {
      const model = getModelById(id);

      expect(model?.showInUI).toBe(true);
      expect(entitlementsByUserType.regular.availableChatModelIds).toContain(
        id
      );
      expect(hasRussianModelText(model?.name ?? "")).toBe(true);
      expect(hasRussianModelText(model?.description ?? "")).toBe(true);
    }
  );

  it.each(DECEMBER_GPT_TEXT_MODELS)(
    "serves $id through $gatewayId as a reasoning model with attachments",
    ({ id, gatewayId }) => {
      expect(myProvider.languageModel(id).modelId).toBe(gatewayId);
      expect(getModelById(id)?.capabilities?.reasoning).toBe(true);
      expect(getModelById(id)?.capabilities?.attachments).toBe(true);
      expect(supportsPdfInput(id)).toBe(true);
      expect(getEffortValues(id)).toEqual(["auto", "low", "medium", "high"]);
    }
  );
});

// Text models added 2026-12-22.
const LATE_DECEMBER_TEXT_MODELS = [
  {
    id: "opus-5.6",
    gatewayId: "anthropic/claude-opus-5.6",
    hasPdfInput: true,
    effortValues: ["auto", "low", "medium", "high"],
  },
  {
    id: "sonnet-5.6",
    gatewayId: "anthropic/claude-sonnet-5.6",
    hasPdfInput: true,
    effortValues: ["auto", "low", "medium", "high"],
  },
  {
    id: "gemini-helium",
    gatewayId: "google/gemini-helium",
    hasPdfInput: true,
    effortValues: ["auto", "low", "high"],
  },
  {
    id: "deepseek-v4.1-flash-1214",
    gatewayId: "deepseek/deepseek-v4.1-flash-1214",
    hasPdfInput: false,
    effortValues: [],
  },
  {
    id: "muse-ember-1.1",
    gatewayId: "meta/muse-ember-1.1",
    hasPdfInput: true,
    effortValues: [],
  },
  {
    id: "muse-glimmer-1.5",
    gatewayId: "meta/muse-glimmer-1.5",
    hasPdfInput: false,
    effortValues: [],
  },
  {
    id: "mistral-5-flash",
    gatewayId: "mistral/mistral-5-flash",
    hasPdfInput: true,
    effortValues: [],
  },
  {
    id: "mistral-5-nano",
    gatewayId: "mistral/mistral-5-nano",
    hasPdfInput: true,
    effortValues: [],
  },
] as const;

describe("late December 2026 text models", () => {
  it.each(LATE_DECEMBER_TEXT_MODELS)(
    "lists $id in the picker with Russian name and description",
    ({ id }) => {
      const model = getModelById(id);

      expect(model?.showInUI).toBe(true);
      expect(entitlementsByUserType.regular.availableChatModelIds).toContain(
        id
      );
      expect(hasRussianModelText(model?.name ?? "")).toBe(true);
      expect(hasRussianModelText(model?.description ?? "")).toBe(true);
    }
  );

  it.each(LATE_DECEMBER_TEXT_MODELS)(
    "serves $id through $gatewayId with the probed capabilities",
    ({ id, gatewayId, hasPdfInput, effortValues }) => {
      expect(myProvider.languageModel(id).modelId).toBe(gatewayId);
      expect(getModelById(id)?.capabilities?.reasoning).toBe(true);
      expect(getModelById(id)?.capabilities?.attachments).toBe(true);
      expect(supportsToolCalling(id)).toBe(true);
      expect(usesReasoningTagMiddleware(id)).toBe(false);
      expect(supportsPdfInput(id)).toBe(hasPdfInput);
      expect(getEffortValues(id)).toEqual(effortValues);
    }
  );
});

// Image and video models added 2026-12-22.
const LATE_DECEMBER_VIDEO_MODELS = [
  { id: "seedance-2.6", gatewayId: "bytedance/seedance-2.6" },
  { id: "seedance-2.6-flash", gatewayId: "bytedance/seedance-2.6-flash" },
  { id: "kling-4.5", gatewayId: "klingai/kling-4.5-preview" },
  { id: "muse-video-2.0", gatewayId: "meta/muse-video-2.0" },
] as const;

const LATE_DECEMBER_MEDIA_MODEL_IDS = [
  "muse-image-2.0",
  ...LATE_DECEMBER_VIDEO_MODELS.map((model) => model.id),
];

const videoValuesOf = (
  modelId: string,
  section: "aspectRatio" | "duration" | "resolution" | "mode"
): string[] =>
  getVideoGenConfig(modelId)[section]?.options.map((option) => option.value) ??
  [];

describe("late December 2026 media models", () => {
  it.each(LATE_DECEMBER_MEDIA_MODEL_IDS)(
    "lists %s in the picker with Russian name and description",
    (id) => {
      const model = getModelById(id);

      expect(model?.showInUI).toBe(true);
      expect(entitlementsByUserType.regular.availableChatModelIds).toContain(
        id
      );
      expect(hasRussianModelText(model?.name ?? "")).toBe(true);
      expect(hasRussianModelText(model?.description ?? "")).toBe(true);
      expect(supportsAttachments(id)).toBe(true);
    }
  );

  it("serves Muse Image 2.0 as a dedicated model with seven ratios", () => {
    expect(isDedicatedImageModel("muse-image-2.0")).toBe(true);
    expect(getDedicatedImageGatewayModelId("muse-image-2.0")).toBe(
      "meta/muse-image-2.0"
    );
    expect(ratioValuesOf("muse-image-2.0")).toEqual([
      "1:1",
      "4:3",
      "3:4",
      "16:9",
      "9:16",
      "3:2",
      "2:3",
    ]);
    expect(getMediaCostEstimateUsd("muse-image-2.0")).toBe(0.015);
  });

  it.each(LATE_DECEMBER_VIDEO_MODELS)(
    "serves $id through $gatewayId with 5 s and 10 s clips",
    ({ id, gatewayId }) => {
      expect(getVideoGenConfig(id).gatewayModelId).toBe(gatewayId);
      expect(getVideoGenConfig(id).imageInput).toBe("optional");
      expect(videoValuesOf(id, "duration")).toEqual(["5", "10"]);
    }
  );

  it.each(["seedance-2.6", "seedance-2.6-flash"])(
    "pins %s at 720p with no resolution picker",
    (id) => {
      expect(getVideoGenConfig(id).fixedResolution).toBe("720p");
      expect(videoValuesOf(id, "resolution")).toEqual([]);
    }
  );

  it("offers Kling 4.5 at 480p by default or 1080p, with no render mode", () => {
    expect(videoValuesOf("kling-4.5", "aspectRatio")).toEqual([
      "16:9",
      "9:16",
      "1:1",
    ]);
    expect(videoValuesOf("kling-4.5", "resolution")).toEqual(["480p", "1080p"]);
    expect(videoValuesOf("kling-4.5", "mode")).toEqual([]);
    expect(validateVideoGenSetting("kling-4.5", undefined)?.resolution).toBe(
      "480p"
    );
  });

  it("offers Muse Video 2.0 the six Seedance ratios", () => {
    expect(videoValuesOf("muse-video-2.0", "aspectRatio")).toEqual(
      videoValuesOf("seedance-2.6", "aspectRatio")
    );
    expect(videoValuesOf("muse-video-2.0", "aspectRatio")).toHaveLength(6);
  });
});

describe("getMediaCostEstimateUsd for per-second video models", () => {
  it.each([
    { id: "seedance-2.6", duration: "10", resolution: undefined, rate: 0.254 },
    {
      id: "seedance-2.6-flash",
      duration: "10",
      resolution: undefined,
      rate: 0.082,
    },
    { id: "kling-4.5", duration: "10", resolution: "480p", rate: 0.066 },
    { id: "kling-4.5", duration: "10", resolution: "1080p", rate: 0.246 },
    { id: "muse-video-2.0", duration: "10", resolution: undefined, rate: 0.08 },
  ])(
    "prices $id at $resolution by its own rate and duration",
    ({ id, duration, resolution, rate }) => {
      expect(getMediaCostEstimateUsd(id, { duration, resolution })).toBeCloseTo(
        rate * 10 * 1.15,
        6
      );
    }
  );

  it.each([
    { id: "seedance-2.6", rate: 0.254 },
    { id: "seedance-2.6-flash", rate: 0.082 },
    { id: "kling-4.5", rate: 0.066 },
    { id: "muse-video-2.0", rate: 0.08 },
  ])("uses the defaults of $id without a setting", ({ id, rate }) => {
    expect(getMediaCostEstimateUsd(id)).toBeCloseTo(rate * 5 * 1.15, 6);
    expect(getMediaCostEstimateUsd(id, {})).toBeCloseTo(rate * 5 * 1.15, 6);
  });

  it("keeps the one number of a model without a per-second rate", () => {
    expect(getMediaCostEstimateUsd("flux-3.1-video", { duration: "10" })).toBe(
      0.8
    );
    expect(getMediaCostEstimateUsd("veo-3.1", { duration: "8" })).toBe(
      undefined
    );
  });
});
