import { describe, expect, it } from "vitest";
import {
  chatModels,
  DEFAULT_CHAT_MODEL,
  getDefaultImageGenSetting,
  getDefaultThinkingSetting,
  getDefaultVideoGenSetting,
  IMAGE_QUALITY_COOKIE_PREFIX,
  THINKING_COOKIE_PREFIX,
  VIDEO_DURATION_COOKIE_PREFIX,
} from "@/lib/ai/models";
import {
  type CookieReader,
  readDefaultChatModelId,
  readInitialModelSettings,
} from "../initial-model-settings";

const readerOf =
  (cookies: Record<string, string>): CookieReader =>
  (name) =>
    cookies[name];

const visibleModels = chatModels.filter((model) => model.showInUI !== false);
const thinkingModel = visibleModels.find((model) => model.thinkingConfig);
const imageModel = visibleModels.find((model) => model.imageGenConfig);
const videoModel = visibleModels.find(
  (model) => model.videoGenConfig && getDefaultVideoGenSetting(model.id)
);
const otherVisibleModel = visibleModels.find(
  (model) => model.id !== DEFAULT_CHAT_MODEL
);

describe("readDefaultChatModelId", () => {
  it("falls back to the default model when the cookie is missing", () => {
    expect(readDefaultChatModelId(readerOf({}))).toBe(DEFAULT_CHAT_MODEL);
  });

  it.each([
    ["hidden", "sonar-pro"],
    ["retired", "gpt-5"],
    ["unknown", "not-a-model"],
    ["empty", ""],
  ])("falls back to the default model for a %s cookie", (_label, value) => {
    expect(readDefaultChatModelId(readerOf({ "chat-model": value }))).toBe(
      DEFAULT_CHAT_MODEL
    );
  });

  it("returns the cookie's model when it is usable", () => {
    const modelId = otherVisibleModel?.id ?? DEFAULT_CHAT_MODEL;

    expect(readDefaultChatModelId(readerOf({ "chat-model": modelId }))).toBe(
      modelId
    );
  });
});

describe("readInitialModelSettings", () => {
  it("falls back to the model's defaults without cookies", () => {
    expect(readInitialModelSettings(readerOf({}), DEFAULT_CHAT_MODEL)).toEqual({
      thinkingSetting: getDefaultThinkingSetting(DEFAULT_CHAT_MODEL),
      imageGenSetting: getDefaultImageGenSetting(DEFAULT_CHAT_MODEL),
      videoGenSetting: getDefaultVideoGenSetting(DEFAULT_CHAT_MODEL),
    });
  });

  it("reads the thinking cookie of the given model only", () => {
    const configuredModel = thinkingModel;
    if (!configuredModel?.thinkingConfig) {
      throw new Error("registry has no model with a thinking config");
    }
    const { thinkingConfig } = configuredModel;
    const savedValue =
      thinkingConfig.type === "effort"
        ? thinkingConfig.values[0]
        : String(thinkingConfig.presets[0].value);
    const read = readerOf({
      [`${THINKING_COOKIE_PREFIX}-${configuredModel.id}`]: savedValue,
    });

    const settings = readInitialModelSettings(read, configuredModel.id);

    expect(settings.thinkingSetting?.value).toBe(
      thinkingConfig.type === "effort" ? savedValue : Number(savedValue)
    );
  });

  it("ignores cookies saved for another model", () => {
    if (!(imageModel && otherVisibleModel)) {
      throw new Error("registry is missing models for this scenario");
    }
    const read = readerOf({
      [`${IMAGE_QUALITY_COOKIE_PREFIX}-${otherVisibleModel.id}`]: "ultra",
    });

    const settings = readInitialModelSettings(read, imageModel.id);

    expect(settings.imageGenSetting).toEqual(
      getDefaultImageGenSetting(imageModel.id)
    );
  });

  it("reads the image quality cookie for the given model", () => {
    const qualitySection = imageModel?.imageGenConfig?.quality;
    const nonDefaultOption = qualitySection?.options.find(
      (option) => option.value !== qualitySection.default
    );
    if (!(imageModel && nonDefaultOption)) {
      throw new Error("registry has no image model with a second quality");
    }
    const read = readerOf({
      [`${IMAGE_QUALITY_COOKIE_PREFIX}-${imageModel.id}`]:
        nonDefaultOption.value,
    });

    const settings = readInitialModelSettings(read, imageModel.id);

    expect(settings.imageGenSetting?.quality).toBe(nonDefaultOption.value);
  });

  it("reads the video duration cookie for the given model", () => {
    const durationSection = videoModel?.videoGenConfig?.duration;
    const nonDefaultOption = durationSection?.options.find(
      (option) => option.value !== durationSection.default
    );
    if (!(videoModel && nonDefaultOption)) {
      throw new Error("registry has no video model with a second duration");
    }
    const read = readerOf({
      [`${VIDEO_DURATION_COOKIE_PREFIX}-${videoModel.id}`]:
        nonDefaultOption.value,
    });

    const settings = readInitialModelSettings(read, videoModel.id);

    expect(settings.videoGenSetting?.duration).toBe(nonDefaultOption.value);
  });

  it("falls back to defaults for an invalid cookie value", () => {
    if (!imageModel) {
      throw new Error("registry has no image model");
    }
    const read = readerOf({
      [`${IMAGE_QUALITY_COOKIE_PREFIX}-${imageModel.id}`]: "not-a-quality",
    });

    const settings = readInitialModelSettings(read, imageModel.id);

    expect(settings.imageGenSetting).toEqual(
      getDefaultImageGenSetting(imageModel.id)
    );
  });
});
