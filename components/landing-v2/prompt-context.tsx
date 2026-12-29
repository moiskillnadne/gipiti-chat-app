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

import { track } from "@/client/shared/analytics/analytics";
import { reportPromptSubmitted } from "@/client/shared/analytics/landing-events";
import {
  decideDraftModelId,
  dropLandingDraft,
  saveLandingDraft,
} from "@/lib/chat/landing-draft";
import {
  LANDING_V2_DEFAULT_TASK_INDEX,
  type LandingRepeat,
  landingV2ExamplePrompts,
  landingV2Tasks,
} from "@/lib/marketing/landing-v2-content";

import { useTypedExample } from "./use-typed-example";

type PromptContextValue = {
  taskIndex: number;
  /** The model the chat will open on; null when it keeps its usual one. */
  modelName: string | null;
  /** The model of the chosen task, shown in the app window. */
  taskModelName: string;
  fieldRef: RefObject<HTMLTextAreaElement>;
  /** The visitor focused the field. */
  handleFocus: () => void;
  /** The visitor changed the text. */
  handleInput: () => void;
  /** Keeps what the field shows for the chat, on the way to sign-up. */
  keepForSignUp: () => void;
  /** The field's own button: `keepForSignUp` and the analytics event. */
  submit: () => void;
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

const toExample = (index: number): LandingRepeat => landingV2Tasks[index];

const isExample = (text: string): boolean =>
  landingV2ExamplePrompts.includes(text);

/** Shared by the field, the tabs, the window and «Сделать так же». */
export const PromptProvider = ({
  children,
}: {
  children: ReactNode;
}): ReactElement => {
  const [taskIndex, setTaskIndex] = useState(LANDING_V2_DEFAULT_TASK_INDEX);
  const [example, setExample] = useState(() =>
    toExample(LANDING_V2_DEFAULT_TASK_INDEX)
  );
  const [isModelApplied, setIsModelApplied] = useState(true);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const exampleRef = useRef(example);
  /** The visitor picked a tab or «Сделать так же» themself. */
  const isChosenRef = useRef(false);
  const { type, finish, stop, isTyping, read } = useTypedExample(fieldRef);

  const decideModelId = useCallback(
    (text: string): string | null =>
      decideDraftModelId({
        text,
        exampleText: exampleRef.current.prompt,
        modelId: exampleRef.current.modelId,
        isChosen: isChosenRef.current,
      }),
    []
  );

  /** Keeps the visitor's own text; an example is not one. */
  const keepTyped = useCallback(
    (text: string): void => {
      const modelId = decideModelId(text);
      setIsModelApplied(modelId !== null);
      if (isExample(text)) {
        dropLandingDraft();
        return;
      }
      saveLandingDraft({ text, modelId });
    },
    [decideModelId]
  );

  const handleInput = useCallback((): void => {
    stop();
    keepTyped(fieldRef.current?.value ?? "");
  }, [stop, keepTyped]);

  const keepForSignUp = useCallback((): void => {
    const text = read();
    saveLandingDraft({ text, modelId: decideModelId(text) });
  }, [read, decideModelId]);

  const submit = useCallback((): void => {
    keepForSignUp();
    reportPromptSubmitted({
      text: read(),
      task: exampleRef.current.id,
      exampleTexts: landingV2ExamplePrompts,
    });
  }, [keepForSignUp, read]);

  const choose = useCallback((next: LandingRepeat): void => {
    exampleRef.current = next;
    isChosenRef.current = true;
    setExample(next);
    setIsModelApplied(true);
  }, []);

  /** Puts an example where there was one, or what the visitor typed. */
  const replaceText = useCallback(
    (text: string): void => {
      dropLandingDraft();
      type(text);
    },
    [type]
  );

  // The one typing effect of a visit. A visitor who got to the field before the
  // scripts did keeps what they typed.
  useEffect(() => {
    const field = fieldRef.current;
    if (field?.value) {
      keepTyped(field.value);
    } else if (field && document.activeElement !== field) {
      type(toExample(LANDING_V2_DEFAULT_TASK_INDEX).prompt);
    }
    return stop;
  }, [type, stop, keepTyped]);

  const selectTask = useCallback(
    (index: number): void => {
      track("landing_example_used", {
        example: `tab_${landingV2Tasks[index].id}`,
      });
      const text = fieldRef.current?.value ?? "";
      const hasOwnText = !isTyping() && text.trim() !== "" && !isExample(text);
      setTaskIndex(index);
      choose(toExample(index));
      // A tab replaces only an example: the visitor's own text stays.
      if (hasOwnText) {
        keepTyped(text);
        return;
      }
      replaceText(toExample(index).prompt);
    },
    [isTyping, choose, keepTyped, replaceText]
  );

  const repeat = useCallback(
    (next: LandingRepeat): void => {
      track("landing_example_used", { example: next.id });
      choose(next);
      const field = fieldRef.current;
      field?.scrollIntoView({ block: "center" });
      // Not on a touch screen: focus would open the keyboard over the page.
      if (window.matchMedia("(pointer: fine)").matches) {
        field?.focus({ preventScroll: true });
      }
      replaceText(next.prompt);
    },
    [choose, replaceText]
  );

  const value = useMemo(
    () => ({
      taskIndex,
      modelName: isModelApplied ? example.modelName : null,
      taskModelName: example.modelName,
      fieldRef,
      handleFocus: finish,
      handleInput,
      keepForSignUp,
      submit,
      selectTask,
      repeat,
    }),
    [
      taskIndex,
      example,
      isModelApplied,
      finish,
      handleInput,
      keepForSignUp,
      submit,
      selectTask,
      repeat,
    ]
  );

  return (
    <PromptContext.Provider value={value}>{children}</PromptContext.Provider>
  );
};
