import {
  getDefaultThinkingSetting,
  normalizeAspectRatio,
} from "@/lib/ai/models";
import {
  getMediaSettingSections,
  getThinkingOptions,
  type MediaSettingKey,
  type ThinkingLevel,
} from "@/lib/model-picker/model-settings";
import type { Model } from "@/server/api/v1/_schemas/model";

/** Resolves a key of one translation namespace to its text. */
export type TextResolver = (key: string) => string;

export type ModelTexts = {
  /** `modelList`: the names and descriptions of the registry. */
  model: TextResolver;
  /** `chat.input`: thinking levels and the titles of the settings. */
  input: TextResolver;
  /** `imageGenSetting`: the names of picture and video values. */
  setting: TextResolver;
};

// The keys the website's picker uses (`components/ui/model-selector/
// setting-labels.ts`, a client module the server cannot import).
const LEVEL_KEYS: Readonly<Record<ThinkingLevel, string>> = {
  auto: "thinkAuto",
  quick: "thinkQuick",
  standard: "thinkStandard",
  extended: "thinkExtended",
};

const TITLE_KEYS: Readonly<Record<MediaSettingKey, string>> = {
  aspectRatio: "imageFormat",
  quality: "imageQuality",
  duration: "videoDuration",
  resolution: "videoResolution",
  mode: "imageQuality",
};

export const toThinkingDto = (
  modelId: string,
  texts: ModelTexts
): Model["thinking"] => {
  const options = getThinkingOptions(modelId);
  const defaultSetting = getDefaultThinkingSetting(modelId);
  if (options.length === 0 || !defaultSetting) {
    return null;
  }

  return {
    options: options.map(({ level, setting }) => ({
      level,
      label: texts.input(LEVEL_KEYS[level]),
      description: texts.input(`${LEVEL_KEYS[level]}Desc`),
      setting,
    })),
    defaultSetting,
  };
};

export const toMediaSettingsDto = (
  modelId: string,
  texts: ModelTexts
): Model["mediaSettings"] =>
  getMediaSettingSections({
    modelId,
    imageGenSetting: undefined,
    videoGenSetting: undefined,
  }).map(({ key, options, defaultValue, isLocked }) => ({
    key,
    title: texts.input(TITLE_KEYS[key]),
    values: options.map((option) => ({
      value: option.value,
      label: texts.setting(option.labelKey),
      aspectRatio:
        key === "aspectRatio"
          ? (normalizeAspectRatio(option.value) ?? null)
          : null,
    })),
    defaultValue,
    isLocked,
  }));
