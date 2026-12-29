import { describe, expect, it } from "vitest";

import {
  type AnswersAction,
  answersReducer,
  createAnswersState,
  hasAnswer,
  toAnswers,
} from "@/components/questions/answers-state";

const questions = [
  { question: "A?", options: [{ label: "x" }, { label: "y" }] },
  { question: "B?", options: [] },
];

const run = (...actions: AnswersAction[]) =>
  actions.reduce(answersReducer, createAnswersState(questions.length));

const toggle = (option: number, isMultiple = false): AnswersAction => ({
  type: "toggle-option",
  option,
  isMultiple,
});

const type = (text: string, isMultiple = false): AnswersAction => ({
  type: "type-own",
  text,
  isMultiple,
});

describe("answersReducer", () => {
  it("keeps one option of a single choice", () => {
    expect(run(toggle(0), toggle(1)).drafts[0].selected).toEqual([1]);
  });

  it("adds and removes options of a multiple choice, in their order", () => {
    const state = run(toggle(1, true), toggle(0, true));

    expect(state.drafts[0].selected).toEqual([0, 1]);
    expect(answersReducer(state, toggle(0, true)).drafts[0].selected).toEqual([
      1,
    ]);
  });

  it("lets an own answer replace the single choice", () => {
    const [draft] = run(toggle(0), type("mine")).drafts;

    expect(draft).toEqual({ selected: [], own: "mine", isOwnChosen: true });
  });

  it("adds an own answer to a multiple choice", () => {
    const [draft] = run(toggle(0, true), type("mine", true)).drafts;

    expect(draft.selected).toEqual([0]);
    expect(draft.isOwnChosen).toBe(true);
  });

  it("keeps the own text when an option is chosen instead", () => {
    const [draft] = run(type("mine"), toggle(1)).drafts;

    expect(draft).toEqual({ selected: [1], own: "mine", isOwnChosen: false });
  });

  it("moves within the questions without losing answers", () => {
    const state = run(
      toggle(0),
      { type: "move", step: 1 },
      { type: "move", step: 1 },
      { type: "move", step: -1 }
    );

    expect(state.index).toBe(0);
    expect(state.drafts[0].selected).toEqual([0]);
  });

  it("clears the answer it skips and stays on the last question", () => {
    const state = run(toggle(0), { type: "skip" }, type("late"), {
      type: "skip",
    });

    expect(state.index).toBe(1);
    expect(state.drafts.map(hasAnswer)).toEqual([false, false]);
  });
});

describe("toAnswers", () => {
  it("does not count a chosen but empty own answer", () => {
    const state = run(type("  "));

    expect(hasAnswer(state.drafts[0])).toBe(false);
    expect(toAnswers(questions, state.drafts)).toEqual([null, null]);
  });

  it("gives the labels, and the own text only while it is chosen", () => {
    const state = run(
      type("dropped"),
      toggle(1),
      { type: "move", step: 1 },
      type("Acme")
    );

    expect(toAnswers(questions, state.drafts)).toEqual([
      { selected: ["y"], own: "" },
      { selected: [], own: "Acme" },
    ]);
  });
});
