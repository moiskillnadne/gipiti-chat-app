import { describe, expect, it } from "vitest";

import { getAnswerOutcome } from "@/lib/messages/answer-steps/answer-outcome";
import { buildAnswerSteps } from "@/lib/messages/answer-steps/build-answer-steps";
import { groupToolRuns } from "@/lib/messages/group-tool-runs";
import type { ChatMessage } from "@/lib/types";

import { getIsLineWorking, getLineView } from "../get-line-state";

type Part = ChatMessage["parts"][number];

const toPart = (part: object): Part => part as Part;

const text = (value: string): Part => toPart({ type: "text", text: value });
const thought = (value: string): Part =>
  toPart({ type: "reasoning", text: value, state: "done" });
const search = (state: string): Part =>
  toPart({
    type: "tool-webSearch",
    toolCallId: "call-1",
    state,
    input: { query: "курс" },
    output: state === "output-available" ? { results: [] } : undefined,
  });
const image = (state: string): Part =>
  toPart({ type: "tool-generateImage", toolCallId: "call-2", state });
const question = (): Part =>
  toPart({
    type: "tool-askUser",
    toolCallId: "call-3",
    state: "output-available",
  });

const getRunParts = (parts: Part[]): Part[] =>
  groupToolRuns(parts).find((part) => part.type === "run-group")?.parts ?? [];

const isWorking = (parts: Part[], isLoading = true): boolean =>
  getIsLineWorking({ parts, runParts: getRunParts(parts), isLoading });

describe("getIsLineWorking", () => {
  it.each<[string, Part[], boolean]>([
    ["nothing has arrived", [], true],
    ["only an empty thought has arrived", [thought("")], true],
    ["a search runs", [search("input-available")], true],
    [
      "the answer began after a search",
      [search("output-available"), text("Итог")],
      false,
    ],
    [
      "a step follows some text",
      [text("Поищу"), search("input-available")],
      true,
    ],
    ["only answer text has arrived", [text("Привет")], false],
    ["an empty text part follows a step", [thought("a"), text("")], true],
    ["a picture is being drawn", [image("input-available")], false],
    [
      "a picture is being drawn after a step",
      [thought("a"), image("input-available")],
      false,
    ],
    [
      "a picture is ready after a step",
      [thought("a"), image("output-available")],
      true,
    ],
    ["a picture is ready and nothing else", [image("output-available")], false],
    ["a question card waits", [thought("a"), question()], false],
    [
      "a video is being made",
      [toPart({ type: "data-mediaGeneration" })],
      false,
    ],
  ])("when %s", (_name, parts, expected) => {
    expect(isWorking(parts)).toBe(expected);
  });

  it("is over once the message is no longer received", () => {
    expect(isWorking([search("input-available")], false)).toBe(false);
  });
});

const getView = (parts: Part[], working: boolean, isQuiet = false) => {
  const steps = buildAnswerSteps(getRunParts(parts), {
    isStreaming: working,
    areThoughtTitles: false,
  });

  return getLineView({
    steps,
    outcome: getAnswerOutcome(steps),
    isWorking: working,
    isQuiet,
  });
};

describe("getLineView", () => {
  it("says it is thinking when there is nothing else to say", () => {
    expect(getView([], true)?.message.key).toBe("live.thinking");
  });

  it("says it is still thinking after a quiet while", () => {
    expect(getView([], true, true)?.message.key).toBe("live.stillThinking");
  });

  it("keeps the words of a running step however quiet it is", () => {
    const view = getView([search("input-available")], true, true);

    expect(view?.message.key).toBe("live.search");
  });

  it("gives the outcome after the work", () => {
    const view = getView([search("output-available")], false);

    expect(view?.message.key).toBe("outcome.searched");
    expect(view?.isWorking).toBe(false);
  });

  it("is absent for an answer without a thought or a step", () => {
    expect(getView([text("Привет")], false)).toBeNull();
  });
});
