import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getAnswerOutcome } from "@/lib/messages/answer-steps/answer-outcome";
import { buildAnswerSteps } from "@/lib/messages/answer-steps/build-answer-steps";
import { groupToolRuns } from "@/lib/messages/group-tool-runs";
import type { ChatMessage } from "@/lib/types";

import {
  ANSWER_SETTLE_MS,
  createStillnessWatch,
  STILL_THINKING_MS,
} from "../create-stillness-watch";
import {
  getAnswerState,
  getHasAnswerArrived,
  getLineActivity,
} from "../get-line-state";
import {
  getCanOpen,
  getLineView,
  getNewsKey,
  getTargetView,
  type LineView,
  type LiveWords,
} from "../get-line-view";

type Part = ChatMessage["parts"][number];

const OUTCOME_KEY_REGEX = /^outcome\./;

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

const getActivity = (parts: Part[], isLoading = true) =>
  getLineActivity({ parts, runParts: getRunParts(parts), isLoading });

describe("getLineActivity", () => {
  it.each<[string, Part[], string]>([
    ["nothing has arrived", [], "working"],
    ["only an empty thought has arrived", [thought("")], "working"],
    ["a search runs", [search("input-available")], "working"],
    [
      "the answer began after a search",
      [search("output-available"), text("Итог")],
      "answering",
    ],
    [
      "a step follows some text",
      [text("Поищу"), search("input-available")],
      "working",
    ],
    ["only answer text has arrived", [text("Привет")], "answering"],
    ["an empty text part follows a step", [thought("a"), text("")], "working"],
    ["a picture is being drawn", [image("input-available")], "card"],
    [
      "a picture is being drawn after a step",
      [thought("a"), image("input-available")],
      "card",
    ],
    [
      "a picture is ready after a step",
      [thought("a"), image("output-available")],
      "working",
    ],
    [
      "a picture is ready and nothing else",
      [image("output-available")],
      "card",
    ],
    ["a question card waits", [thought("a"), question()], "card"],
    [
      "a video is being made",
      [toPart({ type: "data-mediaGeneration" })],
      "card",
    ],
  ])("when %s", (_name, parts, expected) => {
    expect(getActivity(parts)).toBe(expected);
  });

  it("is over once the message is no longer received", () => {
    expect(getActivity([search("input-available")], false)).toBe("over");
  });
});

describe("getAnswerState", () => {
  it.each([
    ["writing", "answering", true, false],
    [null, "answering", false, false],
    [null, "card", false, false],
    [null, "working", false, false],
    ["ready", "over", false, true],
    [null, "over", false, false],
  ] as const)(
    "is %s when %s (settled %s, finished %s)",
    (expected, activity, isSettled, isFinished) => {
      expect(getAnswerState({ activity, isSettled, isFinished })).toBe(
        expected
      );
    }
  );
});

describe("getHasAnswerArrived", () => {
  const toMessage = (parts: Part[]): ChatMessage =>
    ({ id: "m", role: "assistant", parts }) as ChatMessage;

  it.each([
    [true, [text("Готово")]],
    [false, [text("Гот"), toPart({ type: "data-interrupted", data: {} })]],
    [
      false,
      [toPart({ type: "data-mediaGeneration", data: { status: "stopped" } })],
    ],
    [
      true,
      [toPart({ type: "data-mediaGeneration", data: { status: "done" } })],
    ],
  ])("is %s for %j", (expected, parts) => {
    expect(getHasAnswerArrived(toMessage(parts))).toBe(expected);
  });
});

describe("getCanOpen", () => {
  const single = { stepCount: 1, isWorking: false, hasDetails: false };

  it("keeps the button of a window opened while the model worked", () => {
    expect(getCanOpen({ ...single, isButtonKept: true })).toBe(true);
    expect(getCanOpen({ ...single, isButtonKept: false })).toBe(false);
  });

  it("has nothing to open without a step", () => {
    expect(getCanOpen({ ...single, stepCount: 0, isButtonKept: true })).toBe(
      false
    );
  });
});

/** The line of a message as it arrives, with the real settle timer. */
const followLine = () => {
  let settledKey: string | null = null;
  let lastLive: LiveWords | null = null;
  const settle = createStillnessWatch({
    delayMs: ANSWER_SETTLE_MS,
    onStill: (key) => {
      settledKey = key;
    },
  });

  return (parts: Part[], isLoading = true): LineView | null => {
    const runParts = getRunParts(parts);
    const activity = getActivity(parts, isLoading);
    const key = String(runParts.length);
    if (activity === "answering") {
      settle.watch(key);
    } else {
      settle.dispose();
      settledKey = null;
    }
    const steps = buildAnswerSteps(runParts, {
      isStreaming: isLoading,
      areThoughtTitles: false,
    });
    const view = getTargetView({
      activity,
      isSettled: settledKey === key,
      partCount: runParts.length,
      lastLive,
      steps,
      outcome: getAnswerOutcome(steps),
      isQuiet: false,
    });
    if (activity === "working") {
      lastLive = view && { view, partCount: runParts.length };
    }
    return view;
  };
};

describe("getTargetView while text follows a step", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const searching = [search("input-available")];
  const writing = [search("output-available"), text("Нашёл, уточню")];

  it("shows no outcome for a short text between two steps", () => {
    const show = followLine();
    show(searching);

    const held = show(writing);
    vi.advanceTimersByTime(ANSWER_SETTLE_MS - 1);
    const stillHeld = show(writing);
    const next = show([...writing, search("input-available")]);

    expect(held).toMatchObject({ isLit: false, isWorking: true });
    expect(held?.message.key).toBe("live.search");
    expect(stillHeld?.message.key).toBe("live.search");
    expect(next?.message.key).toBe("live.nextSearch");
  });

  it("shows the outcome once the answer has gone on", () => {
    const show = followLine();
    show(searching);
    show(writing);

    vi.advanceTimersByTime(ANSWER_SETTLE_MS);

    expect(show(writing)?.message.key).toBe("outcome.searched");
  });

  it("shows the outcome at once when the message ends sooner", () => {
    const show = followLine();
    show(searching);
    show(writing);

    expect(show(writing, false)?.message.key).toBe("outcome.searched");
  });

  // A replay begins with an empty message, which says «Думаю…».
  it("shows the outcome at once after a reload in the middle", () => {
    const show = followLine();
    show([]);

    expect(show(writing)?.message.key).toBe("outcome.searched");
  });

  it("does not hold words older than the last step", () => {
    const show = followLine();
    show(searching);

    const view = show([
      search("output-available"),
      search("output-available"),
      text("Готово"),
    ]);

    expect(view?.message.key).toMatch(OUTCOME_KEY_REGEX);
  });
});

describe("quiet and a running step", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("does not carry the quiet of a long step over to what follows it", () => {
    let quietKey: string | null = null;
    const watch = createStillnessWatch({
      delayMs: STILL_THINKING_MS,
      onStill: (key) => {
        quietKey = key;
      },
    });
    const show = (parts: Part[]) => {
      const steps = buildAnswerSteps(getRunParts(parts), {
        isStreaming: true,
        areThoughtTitles: false,
      });
      const newsKey = getNewsKey(steps);
      const isQuiet = quietKey === newsKey;
      watch.watch(newsKey);
      return getLineView({
        steps,
        outcome: null,
        isWorking: true,
        isQuiet,
      });
    };
    show([search("input-available")]);
    vi.advanceTimersByTime(STILL_THINKING_MS);

    const running = show([search("input-available")]);
    const after = show([search("output-available")]);

    expect(running?.message.key).toBe("live.search");
    expect(after?.message.key).toBe("live.thinking");
    watch.dispose();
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
