"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useReducer,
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
import { isSelectableChatModel } from "@/lib/chat/chat-model";
import type { ModelSettings } from "@/lib/chat/initial-model-settings";
import { writeChatModelCookie } from "@/lib/chat/model-cookies";
import { createModelLock, reduceModelLock } from "@/lib/chat/model-lock";
import { useModelSettings } from "./use-model-settings";

type ModelContextValue = {
  currentModelId: string;
  /** The chat has a model of its own: picking another one opens a new chat. */
  isModelLocked: boolean;
  /** Free choice in a chat that is not locked. */
  selectModel: (modelId: string) => void;
  /**
   * Switches a chat that is not locked, if the picker offers the model. The
   * user did not pick it, so their saved model stays as it was.
   */
  suggestModel: (modelId: string) => void;
  /** A request is going out: the chat takes the current model. */
  lockModel: () => void;
  /** A send was taken back: a chat that is empty again, and not confirmed, is free. */
  releaseModelLock: (isChatEmptyAgain: boolean) => void;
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
  const [lock, dispatchLock] = useReducer(
    reduceModelLock,
    boundModelId,
    createModelLock
  );
  const { settings, loadSavedSettings } = useModelSettings(
    initialSettings,
    currentModelId
  );
  // The chat's `onData` may hold an older render's callback.
  const currentModelIdRef = useRef(currentModelId);
  currentModelIdRef.current = currentModelId;

  /** Switches the model; its settings are the saved ones of that model. */
  const applyModel = useCallback(
    (modelId: string) => {
      setCurrentModelId(modelId);
      loadSavedSettings(modelId);
    },
    [loadSavedSettings]
  );

  // Picking the current model is filtered out by `decideModelChoice`.
  const selectModel = useCallback(
    (modelId: string) => {
      applyModel(modelId);
      writeChatModelCookie(modelId);
    },
    [applyModel]
  );

  const suggestModel = useCallback(
    (modelId: string) => {
      const isOffered = pickableChatModels.some(
        (model) => model.id === modelId
      );
      if (isOffered && !lock.isLocked) {
        applyModel(modelId);
      }
    },
    [applyModel, lock.isLocked]
  );

  const lockModel = useCallback(
    () => dispatchLock({ type: "send_prepared" }),
    []
  );
  const releaseModelLock = useCallback(
    (isChatEmptyAgain: boolean) =>
      dispatchLock({ type: "send_undone", isChatEmptyAgain }),
    []
  );

  const adoptServerModel = useCallback(
    (modelId: string) => {
      // A model the picker no longer offers leaves the chat as it is (a
      // reload would not bind it either: `resolveChatModelId`).
      if (!isSelectableChatModel(modelId)) {
        return;
      }
      dispatchLock({ type: "model_adopted" });
      // The cookie keeps meaning "the last model the user picked", so it is
      // not written here.
      if (modelId !== currentModelIdRef.current) {
        applyModel(modelId);
      }
    },
    [applyModel]
  );

  const value = useMemo(
    () => ({
      currentModelId,
      isModelLocked: lock.isLocked,
      selectModel,
      suggestModel,
      lockModel,
      releaseModelLock,
      adoptServerModel,
      availableModels: pickableChatModels,
      getModelById,
      ...settings,
    }),
    [
      currentModelId,
      lock.isLocked,
      selectModel,
      suggestModel,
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
