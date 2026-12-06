"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type ChatModel,
  getModelById,
  type ImageGenSetting,
  type ThinkingSetting,
  type VideoGenSetting,
} from "@/lib/ai/models";
import { pickableChatModels } from "@/lib/ai/pickable-models";
import type { ModelSettings } from "@/lib/chat/initial-model-settings";
import { writeChatModelCookie } from "@/lib/chat/model-cookies";
import { useModelSettings } from "./use-model-settings";

type ModelContextValue = {
  currentModelId: string;
  /** The chat has a model of its own: picking another one opens a new chat. */
  isModelLocked: boolean;
  /** Free choice in a chat that is not locked. */
  selectModel: (modelId: string) => void;
  /** A request is going out: the chat takes the current model. */
  lockModel: () => void;
  /** A send was taken back: unlock unless the server confirmed a model. */
  releaseModelLock: () => void;
  /** The server said which model answers: it is the chat's model from now on. */
  adoptServerModel: (modelId: string) => void;
  availableModels: ChatModel[];
  getModelById: (id: string) => ChatModel | undefined;
  currentThinkingSetting: ThinkingSetting | undefined;
  setCurrentThinkingSetting: (setting: ThinkingSetting | undefined) => void;
  currentImageGenSetting: ImageGenSetting | undefined;
  setCurrentImageGenSetting: (setting: ImageGenSetting | undefined) => void;
  currentVideoGenSetting: VideoGenSetting | undefined;
  setCurrentVideoGenSetting: (setting: VideoGenSetting | undefined) => void;
};

type ModelProviderProps = {
  children: ReactNode;
  initialModelId: string;
  initialSettings: ModelSettings;
  /** The model the stored chat is bound to; non-null means it starts locked. */
  boundModelId: string | null;
};

const ModelContext = createContext<ModelContextValue | undefined>(undefined);

/**
 * One provider per chat (keyed by the chat id), so the model of one chat never
 * leaks into another. Choices are written to cookies from the browser: a cookie
 * set in a server action re-renders the route, and on `/chat` that makes a new
 * chat id, remounts this provider and drops a choice that was not sent yet.
 */
export function ModelProvider({
  children,
  initialModelId,
  initialSettings,
  boundModelId,
}: ModelProviderProps) {
  const [currentModelId, setCurrentModelId] = useState(initialModelId);
  const [isModelLocked, setIsModelLocked] = useState(boundModelId !== null);
  // True once the server has named this chat's model (bound at load, or sent
  // in a stream): a taken-back send must not unlock such a chat.
  const isModelConfirmedRef = useRef(boundModelId !== null);
  const { settings, resetSettingsToDefaults } = useModelSettings(
    initialSettings,
    currentModelId
  );
  // `onData` of the chat may hold an older render's callback.
  const currentModelIdRef = useRef(currentModelId);
  currentModelIdRef.current = currentModelId;

  /** Switches the model; its settings start from that model's defaults. */
  const applyModel = useCallback(
    (modelId: string) => {
      setCurrentModelId(modelId);
      resetSettingsToDefaults(modelId);
    },
    [resetSettingsToDefaults]
  );

  const selectModel = useCallback(
    (modelId: string) => {
      if (modelId === currentModelId) {
        return;
      }
      applyModel(modelId);
      writeChatModelCookie(modelId);
    },
    [applyModel, currentModelId]
  );

  const lockModel = useCallback(() => setIsModelLocked(true), []);

  const releaseModelLock = useCallback(() => {
    if (!isModelConfirmedRef.current) {
      setIsModelLocked(false);
    }
  }, []);

  const adoptServerModel = useCallback(
    (modelId: string) => {
      isModelConfirmedRef.current = true;
      setIsModelLocked(true);
      // The cookie keeps meaning "the last model the user picked", so it is
      // not written here.
      if (modelId !== currentModelIdRef.current && getModelById(modelId)) {
        applyModel(modelId);
      }
    },
    [applyModel]
  );

  const value = useMemo(
    () => ({
      currentModelId,
      isModelLocked,
      selectModel,
      lockModel,
      releaseModelLock,
      adoptServerModel,
      availableModels: pickableChatModels,
      getModelById,
      ...settings,
    }),
    [
      currentModelId,
      isModelLocked,
      selectModel,
      lockModel,
      releaseModelLock,
      adoptServerModel,
      settings,
    ]
  );

  return (
    <ModelContext.Provider value={value}>{children}</ModelContext.Provider>
  );
}

export function useModel(): ModelContextValue {
  const context = useContext(ModelContext);
  if (context === undefined) {
    throw new Error("useModel must be used within a ModelProvider");
  }
  return context;
}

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
