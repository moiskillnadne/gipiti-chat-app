"use client";

import { useEffect, useRef } from "react";
import { useModel } from "./model-context";

/** Stable refs to the current model and its settings, for the chat transport. */
export function useModelRefs() {
  const {
    currentModelId,
    currentThinkingSetting,
    currentImageGenSetting,
    currentVideoGenSetting,
  } = useModel();
  const modelIdRef = useRef(currentModelId);
  const thinkingSettingRef = useRef(currentThinkingSetting);
  const imageGenSettingRef = useRef(currentImageGenSetting);
  const videoGenSettingRef = useRef(currentVideoGenSetting);

  useEffect(() => {
    modelIdRef.current = currentModelId;
  }, [currentModelId]);

  useEffect(() => {
    thinkingSettingRef.current = currentThinkingSetting;
  }, [currentThinkingSetting]);

  useEffect(() => {
    imageGenSettingRef.current = currentImageGenSetting;
  }, [currentImageGenSetting]);

  useEffect(() => {
    videoGenSettingRef.current = currentVideoGenSetting;
  }, [currentVideoGenSetting]);

  return {
    modelIdRef,
    thinkingSettingRef,
    imageGenSettingRef,
    videoGenSettingRef,
  };
}
