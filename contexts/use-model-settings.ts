"use client";

import { useCallback, useMemo, useState } from "react";
import {
  getDefaultImageGenSetting,
  getDefaultThinkingSetting,
  getDefaultVideoGenSetting,
  type ImageGenSetting,
  type ThinkingSetting,
  type VideoGenSetting,
} from "@/lib/ai/models";
import type { ModelSettings } from "@/lib/chat/initial-model-settings";
import {
  writeImageGenSettingCookies,
  writeThinkingSettingCookie,
  writeVideoGenSettingCookies,
} from "@/lib/chat/model-cookies";

/**
 * Thinking, image and video settings of the current model. A setter writes the
 * model's cookie at once (from the browser, see `ModelProvider`).
 */
export const useModelSettings = (
  initialSettings: ModelSettings,
  currentModelId: string
) => {
  const [currentThinkingSetting, setThinkingSettingState] = useState(
    initialSettings.thinkingSetting
  );
  const [currentImageGenSetting, setImageGenSettingState] = useState(
    initialSettings.imageGenSetting
  );
  const [currentVideoGenSetting, setVideoGenSettingState] = useState(
    initialSettings.videoGenSetting
  );

  /** A model was picked: its settings start from that model's defaults. */
  const resetSettingsToDefaults = useCallback((modelId: string) => {
    setThinkingSettingState(getDefaultThinkingSetting(modelId));
    setImageGenSettingState(getDefaultImageGenSetting(modelId));
    setVideoGenSettingState(getDefaultVideoGenSetting(modelId));
  }, []);

  const setCurrentThinkingSetting = useCallback(
    (setting: ThinkingSetting | undefined) => {
      setThinkingSettingState(setting);
      if (setting) {
        writeThinkingSettingCookie(currentModelId, setting);
      }
    },
    [currentModelId]
  );

  const setCurrentImageGenSetting = useCallback(
    (setting: ImageGenSetting | undefined) => {
      setImageGenSettingState(setting);
      if (setting) {
        writeImageGenSettingCookies(currentModelId, setting);
      }
    },
    [currentModelId]
  );

  const setCurrentVideoGenSetting = useCallback(
    (setting: VideoGenSetting | undefined) => {
      setVideoGenSettingState(setting);
      if (setting) {
        writeVideoGenSettingCookies(currentModelId, setting);
      }
    },
    [currentModelId]
  );

  const settings = useMemo(
    () => ({
      currentThinkingSetting,
      setCurrentThinkingSetting,
      currentImageGenSetting,
      setCurrentImageGenSetting,
      currentVideoGenSetting,
      setCurrentVideoGenSetting,
    }),
    [
      currentThinkingSetting,
      setCurrentThinkingSetting,
      currentImageGenSetting,
      setCurrentImageGenSetting,
      currentVideoGenSetting,
      setCurrentVideoGenSetting,
    ]
  );

  return { settings, resetSettingsToDefaults };
};
