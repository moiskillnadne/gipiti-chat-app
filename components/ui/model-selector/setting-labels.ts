"use client";

import type { ImageGenOption } from "@/lib/ai/models";
import { useTranslations } from "@/lib/i18n/translate";
import type {
  MediaSettingKey,
  ThinkingLevel,
} from "@/lib/model-picker/model-settings";
import type { PickerView } from "@/lib/model-picker/picker-view";

import { getAspectToken } from "./media-settings-controls";

/** A screen that changes one setting of the current model. */
export type SettingViewKey = Exclude<PickerView, "home" | "all" | "old">;

const RAW_QUALITY_PATTERN = /^\dK$/;

const LEVEL_KEYS: Readonly<Record<ThinkingLevel, string>> = {
  auto: "thinkAuto",
  quick: "thinkQuick",
  standard: "thinkStandard",
  extended: "thinkExtended",
};

const TITLE_KEYS: Readonly<Record<SettingViewKey, string>> = {
  thinking: "think",
  aspectRatio: "imageFormat",
  quality: "imageQuality",
  duration: "videoDuration",
  resolution: "videoResolution",
  // Kling's mode is its quality.
  mode: "imageQuality",
};

/** The words for the model settings, shared by the menu and the model button. */
export function useSettingLabels() {
  const tInput = useTranslations("chat.input");
  const tSetting = useTranslations("imageGenSetting");

  /** The short form of a value: «16:9», «2K», «5с». */
  const getToken = (key: MediaSettingKey, value: string): string => {
    switch (key) {
      case "aspectRatio":
        return getAspectToken(value, tSetting("auto"));
      case "quality":
        return RAW_QUALITY_PATTERN.test(value) ? value : tSetting(value);
      case "duration":
        return tInput("videoSeconds", { value });
      default:
        return value;
    }
  };

  return {
    getToken,
    /** Like `getToken`; a mode's value says nothing, so it takes its name. */
    getOptionToken: (key: MediaSettingKey, option: ImageGenOption): string =>
      key === "mode" ? tSetting(option.labelKey) : getToken(key, option.value),
    getOptionName: (option: ImageGenOption): string =>
      tSetting(option.labelKey),
    getTitle: (view: SettingViewKey): string => tInput(TITLE_KEYS[view]),
    getLevelName: (level: ThinkingLevel): string => tInput(LEVEL_KEYS[level]),
    getLevelDescription: (level: ThinkingLevel): string =>
      tInput(`${LEVEL_KEYS[level]}Desc`),
  };
}
