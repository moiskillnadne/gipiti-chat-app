import { describe, expect, it } from "vitest";
import {
  getDefaultImageGenSetting,
  getDefaultVideoGenSetting,
} from "@/lib/ai/models";
import {
  getMediaSettingSections,
  getModelButtonDetail,
  getThinkingLevel,
  getThinkingOptions,
  mergeMediaSetting,
  THINKING_LEVEL_BARS,
} from "@/lib/model-picker/model-settings";

const describeOptions = (modelId: string): string[] =>
  getThinkingOptions(modelId).map(
    (option) => `${option.level}:${option.setting.value}`
  );

const noSettings = {
  thinkingSetting: undefined,
  imageGenSetting: undefined,
  videoGenSetting: undefined,
};

const sectionsOf = (modelId: string) =>
  getMediaSettingSections({ modelId, ...noSettings });

describe("getThinkingOptions", () => {
  it("offers four levels for a Claude model", () => {
    expect(describeOptions("opus-5.6")).toEqual([
      "auto:auto",
      "quick:low",
      "standard:medium",
      "extended:high",
    ]);
  });

  it("has no standard level for a Gemini model", () => {
    expect(describeOptions("gemini-helium")).toEqual([
      "auto:auto",
      "quick:low",
      "extended:high",
    ]);
  });

  it("maps none to quick when the model has no low", () => {
    expect(describeOptions("gpt-codex-5.3")).toEqual([
      "auto:auto",
      "quick:none",
      "standard:medium",
      "extended:high",
    ]);
  });

  it("is empty for a model without levels or an unknown one", () => {
    expect(getThinkingOptions("gpt-6-luna")).toEqual([]);
    expect(getThinkingOptions("unknown-model")).toEqual([]);
  });

  it("draws as many bars as the level needs", () => {
    expect(THINKING_LEVEL_BARS).toEqual({
      auto: 0,
      quick: 1,
      standard: 2,
      extended: 3,
    });
  });
});

describe("getThinkingLevel", () => {
  it("reads the level of a stored setting", () => {
    const level = getThinkingLevel("opus-5.6", {
      type: "effort",
      value: "high",
    });

    expect(level).toBe("extended");
  });

  it("takes the model's default when nothing is stored", () => {
    expect(getThinkingLevel("opus-5.6", undefined)).toBe("auto");
  });

  it("is null for a setting that matches no offered level", () => {
    expect(
      getThinkingLevel("gemini-helium", { type: "effort", value: "medium" })
    ).toBeNull();
    expect(
      getThinkingLevel("opus-5.6", { type: "budget", value: 1024 })
    ).toBeNull();
  });

  it("is null for a model without levels", () => {
    expect(getThinkingLevel("gpt-6-luna", undefined)).toBeNull();
  });
});

describe("getMediaSettingSections", () => {
  it("lists format then quality for an image model, at their defaults", () => {
    const sections = sectionsOf("nano-banana-3");

    expect(
      sections.map(({ key, value, isLocked }) => ({ key, value, isLocked }))
    ).toEqual([
      {
        key: "aspectRatio",
        value: sections[0].defaultValue,
        isLocked: false,
      },
      { key: "quality", value: sections[1].defaultValue, isLocked: false },
    ]);
  });

  it("locks a section with a single option", () => {
    const quality = sectionsOf("gemini-3.1-flash-lite-image").find(
      (section) => section.key === "quality"
    );

    expect(quality?.isLocked).toBe(true);
    expect(quality?.value).toBe("1K");
  });

  it("has no quality section for a model without one", () => {
    const keys = sectionsOf("grok-imagine-image-2.0").map(({ key }) => key);

    expect(keys).toEqual(["aspectRatio"]);
  });

  it("lists duration and resolution for a video model, in order", () => {
    const keys = sectionsOf("kling-4.5").map(({ key }) => key);

    expect(keys).toEqual(["aspectRatio", "duration", "resolution"]);
  });

  it("has no format section for an image-to-video model", () => {
    const keys = sectionsOf("kling-v3.0-i2v").map(({ key }) => key);

    expect(keys).toEqual(["duration", "mode"]);
  });

  it("shows the chosen value", () => {
    const [aspectRatio] = getMediaSettingSections({
      modelId: "nano-banana-3",
      imageGenSetting: { aspectRatio: "9:16", quality: "4K" },
      videoGenSetting: undefined,
    });

    expect(aspectRatio.value).toBe("9:16");
  });

  it("is empty for a text model", () => {
    expect(sectionsOf("opus-5.6")).toEqual([]);
  });
});

describe("getModelButtonDetail", () => {
  it("names the default level of a text model", () => {
    const detail = getModelButtonDetail({
      modelId: "opus-5.6",
      ...noSettings,
    });

    expect(detail).toEqual({ kind: "level", level: "auto", isDefault: true });
  });

  it("marks a changed level", () => {
    const detail = getModelButtonDetail({
      ...noSettings,
      modelId: "opus-5.6",
      thinkingSetting: { type: "effort", value: "low" },
    });

    expect(detail).toEqual({ kind: "level", level: "quick", isDefault: false });
  });

  it("is null for a text model without levels or with a stray setting", () => {
    expect(
      getModelButtonDetail({ modelId: "gpt-6-luna", ...noSettings })
    ).toBeNull();
    expect(
      getModelButtonDetail({
        ...noSettings,
        modelId: "gemini-helium",
        thinkingSetting: { type: "effort", value: "medium" },
      })
    ).toBeNull();
  });

  it("names format and quality of an image model", () => {
    const detail = getModelButtonDetail({
      ...noSettings,
      modelId: "nano-banana-3",
      imageGenSetting: { aspectRatio: "9:16", quality: "4K" },
    });

    expect(detail).toEqual({
      kind: "media",
      values: [
        { key: "aspectRatio", value: "9:16" },
        { key: "quality", value: "4K" },
      ],
      isDefault: false,
    });
  });

  it("names format and duration of a video model at its defaults", () => {
    const detail = getModelButtonDetail({
      modelId: "kling-4.5",
      ...noSettings,
    });

    expect(detail).toMatchObject({
      kind: "media",
      values: [{ key: "aspectRatio" }, { key: "duration", value: "5" }],
      isDefault: true,
    });
  });

  it("is not default when a setting the button does not name changes", () => {
    const detail = getModelButtonDetail({
      ...noSettings,
      modelId: "kling-v3.0-i2v",
      videoGenSetting: { duration: "5", mode: "pro" },
    });

    expect(detail).toEqual({
      kind: "media",
      values: [{ key: "duration", value: "5" }],
      isDefault: false,
    });
  });
});

describe("mergeMediaSetting", () => {
  it("keeps the chosen quality when the format changes", () => {
    const update = mergeMediaSetting({
      ...noSettings,
      modelId: "gemini-3-pro-image",
      imageGenSetting: { quality: "4K", aspectRatio: "1:1" },
      key: "aspectRatio",
      value: "16:9",
    });

    expect(update).toEqual({
      kind: "image",
      setting: { quality: "4K", aspectRatio: "16:9" },
    });
  });

  it("starts from the model's defaults when nothing is stored", () => {
    const modelId = "gemini-3-pro-image";

    const update = mergeMediaSetting({
      ...noSettings,
      modelId,
      key: "aspectRatio",
      value: "16:9",
    });

    expect(update).toEqual({
      kind: "image",
      setting: {
        ...getDefaultImageGenSetting(modelId),
        aspectRatio: "16:9",
      },
    });
  });

  it("changes one video setting over the defaults", () => {
    const modelId = "veo-3.1";

    const update = mergeMediaSetting({
      ...noSettings,
      modelId,
      key: "duration",
      value: "4",
    });

    expect(update).toEqual({
      kind: "video",
      setting: { ...getDefaultVideoGenSetting(modelId), duration: "4" },
    });
  });

  it("is null for a text model", () => {
    expect(
      mergeMediaSetting({
        ...noSettings,
        modelId: "opus-5.6",
        key: "quality",
        value: "4K",
      })
    ).toBeNull();
  });
});
