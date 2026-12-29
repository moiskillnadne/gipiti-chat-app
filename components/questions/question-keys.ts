/** What a key pressed on the card means. */
export type QuestionKeyIntent =
  | { type: "dismiss" }
  | { type: "advance" }
  | { type: "choose"; option: number }
  | { type: "focus-own" };

export type QuestionKeyPress = {
  key: string;
  isShift: boolean;
  /** Ctrl, Alt or Meta is held: the key is the browser's. */
  isModified: boolean;
  isRepeat: boolean;
  isComposing: boolean;
  /** Where it was pressed. */
  target: "textarea" | "button" | "other";
  /** A phone or a tablet, where Enter in a field is a new line. */
  isTouch: boolean;
  optionCount: number;
};

const DIGIT = /^[1-9]$/;

export const getQuestionKeyIntent = ({
  key,
  isShift,
  isModified,
  isRepeat,
  isComposing,
  target,
  isTouch,
  optionCount,
}: QuestionKeyPress): QuestionKeyIntent | null => {
  if (isComposing || isModified) {
    return null;
  }
  if (key === "Escape") {
    return { type: "dismiss" };
  }
  if (key === "Enter") {
    // A focused button keeps its own Enter; a held key answers one question.
    const isOwnEnter =
      target === "button" ||
      isRepeat ||
      (target === "textarea" && (isTouch || isShift));
    return isOwnEnter ? null : { type: "advance" };
  }
  if (target === "textarea" || !DIGIT.test(key)) {
    return null;
  }
  const option = Number(key) - 1;
  if (option < optionCount) {
    return { type: "choose", option };
  }
  return option === optionCount ? { type: "focus-own" } : null;
};
