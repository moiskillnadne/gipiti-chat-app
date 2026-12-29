"use client";

import { useLayoutEffect, useReducer, useRef } from "react";

import { track } from "@/client/shared/analytics/analytics";
import { type AskUserQuestion, buildAnswersText } from "@/lib/chat/ask-user";
import { useTranslations } from "@/lib/i18n/translate";

import {
  type AnswerDraft,
  type AnswersAction,
  type AnswersState,
  answersReducer,
  createAnswersState,
  hasAnswer,
  toAnswers,
} from "./answers-state";

type UseQuestionAnswersOptions = {
  questions: readonly AskUserQuestion[];
  savedAnswers: AnswersState | undefined;
  onAnswersChange: (answers: AnswersState) => void;
  onSubmit: (text: string) => void;
};

type UseQuestionAnswers = {
  index: number;
  draft: AnswerDraft;
  isLast: boolean;
  canAdvance: boolean;
  dispatch: (action: AnswersAction) => void;
  /** To the next question, or send from the last; only with an answer. */
  advance: () => void;
  /** Drops this question's answer and moves on; sends from the last. */
  skip: () => void;
};

export const useQuestionAnswers = ({
  questions,
  savedAnswers,
  onAnswersChange,
  onSubmit,
}: UseQuestionAnswersOptions): UseQuestionAnswers => {
  const t = useTranslations("chat.questions");
  const [state, dispatch] = useReducer(
    answersReducer,
    savedAnswers,
    (saved) => saved ?? createAnswersState(questions.length)
  );
  // Read only on mount: the next card of this message starts from it.
  useLayoutEffect(() => {
    onAnswersChange(state);
  }, [state, onAnswersChange]);
  const isSentRef = useRef(false);
  const draft = state.drafts[state.index];
  const isLast = state.index === questions.length - 1;
  const canAdvance = hasAnswer(draft);

  const send = ({ drafts }: AnswersState): void => {
    if (isSentRef.current) {
      return;
    }
    isSentRef.current = true;
    const answers = toAnswers(questions, drafts);
    track("questions_answered", {
      questionCount: questions.length,
      skippedCount: answers.filter((answer) => answer === null).length,
      hasOwnAnswer: answers.some((answer) => Boolean(answer?.own.trim())),
    });
    onSubmit(buildAnswersText(questions, answers, t("skipped")));
  };

  const advance = (): void => {
    if (!canAdvance) {
      return;
    }
    if (isLast) {
      send(state);
      return;
    }
    dispatch({ type: "move", step: 1 });
  };

  const skip = (): void => {
    dispatch({ type: "skip" });
    if (isLast) {
      send(answersReducer(state, { type: "skip" }));
    }
  };

  return {
    index: state.index,
    draft,
    isLast,
    canAdvance,
    dispatch,
    advance,
    skip,
  };
};
