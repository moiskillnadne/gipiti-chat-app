"use client";

import {
  createContext,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { saveLandingDraft } from "@/lib/chat/landing-draft";
import {
  LANDING_V2_DEFAULT_TASK_INDEX,
  type LandingRepeat,
  landingV2Tasks,
} from "@/lib/marketing/landing-v2-content";

const TYPING_STEP_MS = 32;
const TYPING_CHARACTERS_PER_STEP = 2;

type PromptModel = { id: string; name: string };

type PromptContextValue = {
  taskIndex: number;
  model: PromptModel;
  fieldRef: RefObject<HTMLTextAreaElement>;
  stopTyping: () => void;
  /** The text of the field; the whole example while it is still being typed. */
  readText: () => string;
  selectTask: (index: number) => void;
  /** Puts an example's prompt into the field at the top and shows the field. */
  repeat: (example: LandingRepeat) => void;
};

const PromptContext = createContext<PromptContextValue | null>(null);

export const usePrompt = (): PromptContextValue => {
  const value = useContext(PromptContext);
  if (!value) {
    throw new Error("usePrompt needs a PromptProvider above it");
  }
  return value;
};

const toModel = (index: number): PromptModel => ({
  id: landingV2Tasks[index].modelId,
  name: landingV2Tasks[index].modelName,
});

/**
 * What the field, the task tabs, the app window and the «Сделать так же»
 * buttons share. The text itself stays in the DOM field: typing into it, by the
 * effect or by the visitor, re-renders nothing.
 */
export const PromptProvider = ({
  children,
}: {
  children: ReactNode;
}): ReactElement => {
  const [taskIndex, setTaskIndex] = useState(LANDING_V2_DEFAULT_TASK_INDEX);
  const [model, setModel] = useState(() =>
    toModel(LANDING_V2_DEFAULT_TASK_INDEX)
  );
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const timerRef = useRef<number | undefined>(undefined);
  /** The example being typed, until it is finished or the visitor steps in. */
  const typingRef = useRef<string | null>(null);

  const stopTyping = useCallback((): void => {
    window.clearInterval(timerRef.current);
    typingRef.current = null;
  }, []);

  const readText = useCallback(
    (): string => typingRef.current ?? fieldRef.current?.value ?? "",
    []
  );

  const type = useCallback(
    (text: string): void => {
      stopTyping();
      const field = fieldRef.current;
      if (!field) {
        return;
      }
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        field.value = text;
        return;
      }
      let length = 0;
      typingRef.current = text;
      timerRef.current = window.setInterval(() => {
        length += TYPING_CHARACTERS_PER_STEP;
        field.value = text.slice(0, length);
        if (length >= text.length) {
          stopTyping();
        }
      }, TYPING_STEP_MS);
    },
    [stopTyping]
  );

  /** Another example replaces what the visitor typed, and its kept copy. */
  const replaceText = useCallback(
    (text: string): void => {
      saveLandingDraft({ text: "", modelId: "" });
      type(text);
    },
    [type]
  );

  // The one typing effect of a visit. A visitor who got to the field before the
  // scripts did keeps what they typed.
  useEffect(() => {
    const field = fieldRef.current;
    if (field?.value) {
      // Typed before the scripts ran.
      saveLandingDraft({
        text: field.value,
        modelId: toModel(LANDING_V2_DEFAULT_TASK_INDEX).id,
      });
    } else if (field && document.activeElement !== field) {
      type(landingV2Tasks[LANDING_V2_DEFAULT_TASK_INDEX].prompt);
    }
    return stopTyping;
  }, [type, stopTyping]);

  const selectTask = useCallback(
    (index: number): void => {
      setTaskIndex(index);
      setModel(toModel(index));
      replaceText(landingV2Tasks[index].prompt);
    },
    [replaceText]
  );

  const repeat = useCallback(
    ({ prompt, modelId, modelName }: LandingRepeat): void => {
      setModel({ id: modelId, name: modelName });
      const field = fieldRef.current;
      field?.scrollIntoView({ block: "center" });
      // Not on a touch screen: focus would open the keyboard over the page.
      // Before the typing, because focusing the field stops it.
      if (window.matchMedia("(pointer: fine)").matches) {
        field?.focus({ preventScroll: true });
      }
      replaceText(prompt);
    },
    [replaceText]
  );

  const value = useMemo(
    () => ({
      taskIndex,
      model,
      fieldRef,
      stopTyping,
      readText,
      selectTask,
      repeat,
    }),
    [taskIndex, model, stopTyping, readText, selectTask, repeat]
  );

  return (
    <PromptContext.Provider value={value}>{children}</PromptContext.Provider>
  );
};
