import { describe, expect, it } from "vitest";

import {
  getQuestionKeyIntent,
  type QuestionKeyPress,
} from "@/components/questions/question-keys";

const press = (overrides: Partial<QuestionKeyPress>) =>
  getQuestionKeyIntent({
    key: "Enter",
    isShift: false,
    isModified: false,
    isRepeat: false,
    isComposing: false,
    target: "other",
    isTouch: false,
    optionCount: 3,
    ...overrides,
  });

describe("getQuestionKeyIntent", () => {
  it.each([
    ["1", { type: "choose", option: 0 }],
    ["3", { type: "choose", option: 2 }],
    ["4", { type: "focus-own" }],
    ["5", null],
    ["0", null],
    ["a", null],
    ["Escape", { type: "dismiss" }],
    ["Enter", { type: "advance" }],
  ])("reads %s", (key, intent) => {
    expect(press({ key })).toEqual(intent);
  });

  it.each([
    ["a digit typed in the field", { key: "1", target: "textarea" as const }],
    [
      "Shift+Enter in the field",
      { isShift: true, target: "textarea" as const },
    ],
    [
      "Enter in the field on touch",
      { isTouch: true, target: "textarea" as const },
    ],
    ["Enter on a button", { target: "button" as const }],
    ["a held Enter", { isRepeat: true }],
    ["a key of an input method", { isComposing: true }],
    ["a browser shortcut", { key: "1", isModified: true }],
  ])("leaves %s alone", (_name, overrides) => {
    expect(press(overrides)).toBeNull();
  });

  it("sends on Enter in the field on desktop", () => {
    expect(press({ target: "textarea" })).toEqual({ type: "advance" });
  });
});
