"use client";

import { useCallback, useMemo, useState } from "react";
import type {
  ImageGenSetting,
  ThinkingSetting,
  VideoGenSetting,
} from "@/lib/ai/models";
import {
  type ModelSettings,
  readInitialModelSettings,
} from "@/lib/chat/initial-model-settings";
import {
  readBrowserCookie,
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

  /**
   * A model became current: its settings are the saved ones (defaults where
   * nothing is saved), the same as when a page opens on that model.
   */
  const loadSavedSettings = useCallback((modelId: string) => {
    const saved = readInitialModelSettings(readBrowserCookie, modelId);
    setThinkingSettingState(saved.thinkingSetting);
    setImageGenSettingState(saved.imageGenSetting);
    setVideoGenSettingState(saved.videoGenSetting);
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

  return { settings, loadSavedSettings };
};
