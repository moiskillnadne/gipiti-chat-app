"use client";

import { type RefObject, useId } from "react";

import { toPlainText } from "@/components/integrations/to-plain-text";
import type { AskUserQuestion } from "@/lib/chat/ask-user";
import { useTranslations } from "@/lib/i18n/translate";

import { AnswerField } from "./answer-field";
import type { AnswerDraft, AnswersAction } from "./answers-state";
import { OwnAnswerRow } from "./own-answer-row";
import { QuestionOption } from "./question-option";
import { toStableKeys } from "./to-stable-keys";

type QuestionBodyProps = {
  question: AskUserQuestion;
  draft: AnswerDraft;
  headingRef: RefObject<HTMLHeadingElement>;
  fieldRef: RefObject<HTMLTextAreaElement>;
  dispatch: (action: AnswersAction) => void;
};

/** One question with its answers, or with a field when none can be listed. */
export const QuestionBody = ({
  question,
  draft,
  headingRef,
  fieldRef,
  dispatch,
}: QuestionBodyProps) => {
  const t = useTranslations("chat.questions");
  const headingId = useId();
  const name = useId();
  const { options } = question;
  const isMultiple = question.isMultiple ?? false;
  const isOpenQuestion = options.length === 0;
  const keys = toStableKeys(options.map(({ label }) => label));

  return (
    <fieldset
      aria-labelledby={headingId}
      className="fade-in min-w-0 animate-in duration-[160ms] motion-reduce:animate-none"
    >
      <h2
        className="mx-5 mt-1.5 mb-3 text-balance font-medium text-ink text-lg leading-snug outline-none"
        id={headingId}
        ref={headingRef}
        tabIndex={-1}
      >
        {toPlainText(question.question)}
      </h2>
      {isMultiple && !isOpenQuestion && (
        <p className="-mt-2 mx-5 mb-3 text-[13px] text-ink-3">
          {t("multipleHint")}
        </p>
      )}
      {isOpenQuestion ? (
        <div className="px-5 pb-1">
          <AnswerField
            className="focus-visible:-outline-offset-1 rounded-xl border border-rule-strong bg-card px-3 py-2.5 focus-visible:border-ink"
            label={t("answerField")}
            onChange={(text) =>
              dispatch({ type: "type-own", text, isMultiple })
            }
            onFocus={() => dispatch({ type: "choose-own", isMultiple })}
            placeholder={t("answerField")}
            ref={fieldRef}
            value={draft.own}
          />
        </div>
      ) : (
        <div className="px-2">
          {options.map((option, index) => (
            <QuestionOption
              isChecked={draft.selected.includes(index)}
              isMultiple={isMultiple}
              key={keys[index]}
              name={name}
              number={index + 1}
              onToggle={() =>
                dispatch({
                  type: "toggle-option",
                  option: index,
                  isMultiple,
                })
              }
              option={option}
            />
          ))}
          <OwnAnswerRow
            dispatch={dispatch}
            draft={draft}
            fieldRef={fieldRef}
            isMultiple={isMultiple}
            name={name}
          />
        </div>
      )}
    </fieldset>
  );
};
