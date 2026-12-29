"use client";

import type { KeyboardEvent, RefObject } from "react";

import type { AskUserQuestion } from "@/lib/chat/ask-user";

import type { AnswersAction } from "./answers-state";
import { isTouchOnly } from "./is-touch-only";
import { getQuestionKeyIntent, type QuestionKeyPress } from "./question-keys";

type UseQuestionKeysOptions = {
  question: AskUserQuestion;
  fieldRef: RefObject<HTMLTextAreaElement>;
  dispatch: (action: AnswersAction) => void;
  advance: () => void;
  dismiss: () => void;
};

const getTargetKind = (target: EventTarget): QuestionKeyPress["target"] => {
  if (target instanceof HTMLTextAreaElement) {
    return "textarea";
  }
  return target instanceof HTMLButtonElement ? "button" : "other";
};

/** The card's keyboard: bound to the card, not to the window. */
export const useQuestionKeys = ({
  question,
  fieldRef,
  dispatch,
  advance,
  dismiss,
}: UseQuestionKeysOptions): ((event: KeyboardEvent) => void) => {
  const isMultiple = question.isMultiple ?? false;

  return (event) => {
    const intent = getQuestionKeyIntent({
      key: event.key,
      isShift: event.shiftKey,
      isModified: event.ctrlKey || event.metaKey || event.altKey,
      isRepeat: event.repeat,
      isComposing: event.nativeEvent.isComposing,
      target: getTargetKind(event.target),
      isTouch: isTouchOnly(),
      optionCount: question.options.length,
    });
    if (!intent) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (intent.type === "dismiss") {
      dismiss();
    } else if (intent.type === "advance") {
      advance();
    } else if (intent.type === "choose") {
      dispatch({ type: "toggle-option", option: intent.option, isMultiple });
    } else {
      fieldRef.current?.focus();
    }
  };
};
