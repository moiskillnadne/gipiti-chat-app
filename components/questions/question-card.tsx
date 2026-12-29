"use client";

import { type RefObject, useEffect, useId, useRef } from "react";

import { track } from "@/client/shared/analytics/analytics";
import { trackOnce } from "@/client/shared/analytics/track-once";
import { toPlainText } from "@/components/integrations/to-plain-text";
import { useTranslations } from "@/lib/i18n/translate";

import { QuestionBody } from "./question-body";
import { QuestionCardFooter } from "./question-card-footer";
import { QuestionCardHeader } from "./question-card-header";
import type { ComposerQuestions } from "./questions-types";
import { toStableKeys } from "./to-stable-keys";
import { useQuestionAnswers } from "./use-question-answers";
import { useQuestionFocus } from "./use-question-focus";
import { useQuestionKeys } from "./use-question-keys";

type QuestionCardProps = {
  questions: ComposerQuestions;
  /** The composer the card stands in for: its focus may be taken over. */
  composerRef: RefObject<HTMLElement | null>;
  onSubmit: (text: string) => void;
  onDismiss: () => void;
};

/** The questions of an answer, shown in the composer's place. */
export const QuestionCard = ({
  questions: { messageId, input, savedAnswers, onAnswersChange },
  composerRef,
  onSubmit,
  onDismiss,
}: QuestionCardProps) => {
  const t = useTranslations("chat.questions");
  const titleId = useId();
  const cardRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const { index, draft, isLast, canAdvance, dispatch, advance, skip } =
    useQuestionAnswers({
      questions: input.questions,
      savedAnswers,
      onAnswersChange,
      onSubmit,
    });
  const question = input.questions[index];
  const questionCount = input.questions.length;
  const questionKeys = toStableKeys(input.questions.map((q) => q.question));

  useEffect(() => {
    trackOnce(`questions_shown:${messageId}`, () =>
      track("questions_shown", { questionCount })
    );
  }, [messageId, questionCount]);

  useQuestionFocus({
    index,
    isOpenQuestion: question.options.length === 0,
    cardRef,
    composerRef,
    headingRef,
    fieldRef,
  });
  const onKeyDown = useQuestionKeys({
    question,
    fieldRef,
    dispatch,
    advance,
    dismiss: onDismiss,
  });
  const title = input.title ? toPlainText(input.title) : t("title");

  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: the keys of the controls inside
    <section
      // Not `aria-label`: Webvisor sends that one as it is, and this is chat text
      aria-labelledby={titleId}
      className="fade-in slide-in-from-bottom-2 flex max-h-[min(70dvh,560px)] w-full min-w-0 animate-in flex-col overflow-hidden rounded-[26px] border border-rule bg-card shadow-lg duration-[240ms] ease-canon [overflow-wrap:anywhere] motion-reduce:animate-none md:rounded-[20px]"
      data-testid="question-card"
      onKeyDown={onKeyDown}
      ref={cardRef}
    >
      <QuestionCardHeader
        index={index}
        onDismiss={onDismiss}
        onMove={(step) => dispatch({ type: "move", step })}
        title={title}
        titleId={titleId}
        total={questionCount}
      />
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <QuestionBody
          dispatch={dispatch}
          draft={draft}
          fieldRef={fieldRef}
          headingRef={headingRef}
          key={questionKeys[index]}
          question={question}
        />
      </div>
      <QuestionCardFooter
        canAdvance={canAdvance}
        isLast={isLast}
        onAdvance={advance}
        onSkip={skip}
      />
    </section>
  );
};
