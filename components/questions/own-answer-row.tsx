"use client";

import type { RefObject } from "react";

import { useTranslations } from "@/lib/i18n/translate";

import { AnswerField } from "./answer-field";
import type { AnswerDraft, AnswersAction } from "./answers-state";
import { CHOICE_ROW_CLASS, ChoiceMark } from "./choice-mark";

type OwnAnswerRowProps = {
  draft: AnswerDraft;
  name: string;
  isMultiple: boolean;
  fieldRef: RefObject<HTMLTextAreaElement>;
  dispatch: (action: AnswersAction) => void;
};

/** The last row of the options: the user's own answer. */
export const OwnAnswerRow = ({
  draft,
  name,
  isMultiple,
  fieldRef,
  dispatch,
}: OwnAnswerRowProps) => {
  const t = useTranslations("chat.questions");

  // Not one `label`: it would hold two controls.
  return (
    <div className={CHOICE_ROW_CLASS} data-selected={draft.isOwnChosen}>
      <label className="flex h-[22px] cursor-pointer items-center">
        <input
          aria-label={t("own")}
          checked={draft.isOwnChosen}
          className="peer sr-only"
          name={name}
          onChange={() => {
            if (draft.isOwnChosen) {
              dispatch({ type: "drop-own" });
              return;
            }
            dispatch({ type: "choose-own", isMultiple });
            fieldRef.current?.focus();
          }}
          type={isMultiple ? "checkbox" : "radio"}
        />
        <ChoiceMark isChecked={draft.isOwnChosen} isMultiple={isMultiple} />
      </label>
      <AnswerField
        className="outline-none"
        label={t("ownField")}
        onChange={(text) => dispatch({ type: "type-own", text, isMultiple })}
        onFocus={() => dispatch({ type: "choose-own", isMultiple })}
        placeholder={t("own")}
        ref={fieldRef}
        value={draft.own}
      />
    </div>
  );
};
