/** What the user has chosen on a card. Pure: the card only draws it. */
import type { AskUserQuestion, QuestionAnswer } from "@/lib/chat/ask-user";

export type AnswerDraft = {
  /** Indexes of the chosen options; labels may repeat. */
  selected: readonly number[];
  /** Kept while the own answer is not chosen. */
  own: string;
  isOwnChosen: boolean;
};

export type AnswersState = {
  index: number;
  drafts: readonly AnswerDraft[];
};

export type AnswersAction =
  | { type: "toggle-option"; option: number; isMultiple: boolean }
  | { type: "choose-own"; isMultiple: boolean }
  | { type: "drop-own" }
  | { type: "type-own"; text: string; isMultiple: boolean }
  | { type: "move"; step: -1 | 1 }
  | { type: "skip" };

const EMPTY_DRAFT: AnswerDraft = {
  selected: [],
  own: "",
  isOwnChosen: false,
};

export const createAnswersState = (count: number): AnswersState => ({
  index: 0,
  drafts: Array.from({ length: count }, () => EMPTY_DRAFT),
});

const clampIndex = (index: number, count: number): number =>
  Math.max(0, Math.min(index, count - 1));

const toggleOption = (
  draft: AnswerDraft,
  option: number,
  isMultiple: boolean
): AnswerDraft => {
  if (!isMultiple) {
    return { ...draft, selected: [option], isOwnChosen: false };
  }
  const selected = draft.selected.includes(option)
    ? draft.selected.filter((chosen) => chosen !== option)
    : [...draft.selected, option].sort((a, b) => a - b);

  return { ...draft, selected };
};

const chooseOwn = (draft: AnswerDraft, isMultiple: boolean): AnswerDraft => ({
  ...draft,
  selected: isMultiple ? draft.selected : [],
  isOwnChosen: true,
});

const updateDraft = (
  draft: AnswerDraft,
  action: Exclude<AnswersAction, { type: "move" }>
): AnswerDraft => {
  switch (action.type) {
    case "toggle-option":
      return toggleOption(draft, action.option, action.isMultiple);
    case "choose-own":
      return chooseOwn(draft, action.isMultiple);
    case "drop-own":
      return { ...draft, isOwnChosen: false };
    case "type-own":
      return { ...chooseOwn(draft, action.isMultiple), own: action.text };
    default:
      return EMPTY_DRAFT;
  }
};

export const answersReducer = (
  state: AnswersState,
  action: AnswersAction
): AnswersState => {
  const count = state.drafts.length;
  if (action.type === "move") {
    return { ...state, index: clampIndex(state.index + action.step, count) };
  }
  const drafts = state.drafts.map((draft, index) =>
    index === state.index ? updateDraft(draft, action) : draft
  );

  return {
    drafts,
    index:
      action.type === "skip" ? clampIndex(state.index + 1, count) : state.index,
  };
};

export const hasAnswer = (draft: AnswerDraft): boolean =>
  draft.selected.length > 0 || (draft.isOwnChosen && draft.own.trim() !== "");

/** The drafts as `buildAnswersText` takes them: null is a skipped question. */
export const toAnswers = (
  questions: readonly AskUserQuestion[],
  drafts: readonly AnswerDraft[]
): (QuestionAnswer | null)[] =>
  questions.map(({ options }, index) => {
    const draft = drafts[index];
    if (!(draft && hasAnswer(draft))) {
      return null;
    }
    return {
      selected: draft.selected.map((option) => options[option]?.label ?? ""),
      own: draft.isOwnChosen ? draft.own : "",
    };
  });
