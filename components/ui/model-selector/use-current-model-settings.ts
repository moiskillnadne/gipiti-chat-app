"use client";

import { useModel } from "@/contexts/model-context";
import {
  getDefaultImageGenSetting,
  getDefaultVideoGenSetting,
  type ImageGenSetting,
  supportsImageGenConfig,
  type VideoGenSetting,
} from "@/lib/ai/models";
import {
  getMediaSettingSections,
  getThinkingLevel,
  getThinkingOptions,
  type MediaSettingKey,
  type MediaSettingSection,
  type ThinkingLevel,
  type ThinkingOption,
} from "@/lib/model-picker/model-settings";

export type ThinkingControl = {
  options: ThinkingOption[];
  level: ThinkingLevel | null;
  isLocked: boolean;
  select: (level: ThinkingLevel) => void;
};

export type CurrentModelSettings = {
  /** null for a model without thinking levels. */
  thinking: ThinkingControl | null;
  media: MediaSettingSection[];
  selectMedia: (key: MediaSettingKey, value: string) => void;
};

/** The settings the current model offers, with their values and setters. */
export function useCurrentModelSettings(): CurrentModelSettings {
  const {
    currentModelId,
    currentThinkingSetting,
    setCurrentThinkingSetting,
    currentImageGenSetting,
    setCurrentImageGenSetting,
    currentVideoGenSetting,
    setCurrentVideoGenSetting,
  } = useModel();

  const options = getThinkingOptions(currentModelId);
  const thinking: ThinkingControl | null =
    options.length === 0
      ? null
      : {
          options,
          level: getThinkingLevel(currentModelId, currentThinkingSetting),
          isLocked: options.length === 1,
          select: (level) => {
            const option = options.find(
              (candidate) => candidate.level === level
            );
            if (option) {
              setCurrentThinkingSetting(option.setting);
            }
          },
        };

  const media = getMediaSettingSections({
    modelId: currentModelId,
    imageGenSetting: currentImageGenSetting,
    videoGenSetting: currentVideoGenSetting,
  });

  const selectMedia = (key: MediaSettingKey, value: string): void => {
    if (supportsImageGenConfig(currentModelId)) {
      setCurrentImageGenSetting({
        ...(currentImageGenSetting ??
          getDefaultImageGenSetting(currentModelId)),
        [key]: value,
      } as ImageGenSetting);
      return;
    }
    setCurrentVideoGenSetting({
      ...(currentVideoGenSetting ?? getDefaultVideoGenSetting(currentModelId)),
      [key]: value,
    } as VideoGenSetting);
  };

  return { thinking, media, selectMedia };
}
