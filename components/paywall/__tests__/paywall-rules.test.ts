import { describe, expect, it } from "vitest";
import {
  canOpenKeptCut,
  decideAfterAnswer,
  EMPTY_PAYWALL_MEMORY,
  findWaitingQuestionId,
  getHeadingKind,
  isAnswerCutByBalance,
  isBalanceOver,
  isVisitWindowDue,
  markShown,
  type PaywallMemory,
  readQuestionState,
  touchActivity,
  VISIT_PAUSE_MS,
  VISIT_WINDOW_GAP_MS,
} from "../paywall-rules";

const NOW = 1_800_000_000_000;

const visitMemory = (
  overrides: Partial<PaywallMemory> = {}
): PaywallMemory => ({
  ...EMPTY_PAYWALL_MEMORY,
  epoch: "credit-1",
  visitStartedAt: NOW - 1000,
  lastActivityAt: NOW,
  ...overrides,
});

const decide = (
  memory: PaywallMemory,
  percent: number,
  { epoch = "credit-1", isVisitPending = false } = {}
) => decideAfterAnswer({ memory, percent, epoch, isVisitPending, now: NOW });

describe("visits", () => {
  it("starts a visit at the first activity", () => {
    const touched = touchActivity(EMPTY_PAYWALL_MEMORY, NOW);

    expect(touched.isNewVisit).toBe(true);
    expect(touched.memory.visitStartedAt).toBe(NOW);
  });

  it("keeps the visit through a pause of exactly 30 minutes", () => {
    const memory = visitMemory({ lastActivityAt: NOW - VISIT_PAUSE_MS });

    const touched = touchActivity(memory, NOW);

    expect(touched.isNewVisit).toBe(false);
    expect(touched.memory.visitStartedAt).toBe(memory.visitStartedAt);
    expect(touched.memory.lastActivityAt).toBe(NOW);
  });

  it("starts a new visit after a longer pause", () => {
    const memory = visitMemory({ lastActivityAt: NOW - VISIT_PAUSE_MS - 1 });

    expect(touchActivity(memory, NOW).isNewVisit).toBe(true);
  });
});

describe("the window after an answer", () => {
  it.each([
    [49, null],
    [50, "threshold_50"],
    [74, "threshold_50"],
    [75, "threshold_75"],
    [100, "threshold_75"],
  ])("at %i%% spent is %s", (percent, trigger) => {
    expect(decide(visitMemory(), percent)).toBe(trigger);
  });

  it("passes both thresholds with one window of the higher one", () => {
    const memory = markShown(visitMemory(), {
      percent: 80,
      epoch: "credit-1",
      now: NOW,
    });

    expect(memory.shownThresholds).toEqual([50, 75]);
    expect(memory.showCount).toBe(1);
    expect(
      decide({ ...memory, lastShownVisit: null, lastShownAt: null }, 80)
    ).toBeNull();
  });

  it("does not count a window that only shows a held payment", () => {
    const memory = markShown(visitMemory({ showCount: 2 }), {
      percent: 80,
      epoch: "credit-1",
      now: NOW,
      isCounted: false,
    });

    expect(memory.showCount).toBe(2);
    // It still takes the visit: no second window on the next answer.
    expect(decide(memory, 80)).toBeNull();
  });

  it("shows one window a visit", () => {
    const memory = markShown(visitMemory(), {
      percent: 55,
      epoch: "credit-1",
      now: NOW,
    });

    expect(decide(memory, 80)).toBeNull();
    expect(decide({ ...memory, visitStartedAt: NOW }, 80)).toBe("threshold_75");
  });

  it("arms the thresholds again in a new balance epoch", () => {
    const memory = visitMemory({ shownThresholds: [50, 75] });

    expect(decide(memory, 60)).toBeNull();
    expect(decide(memory, 60, { epoch: "credit-2" })).toBe("threshold_50");
  });

  it("drops the old epoch's marks when a window of a new one is shown", () => {
    const memory = visitMemory({ shownThresholds: [50, 75] });

    const marked = markShown(memory, {
      percent: 10,
      epoch: "credit-2",
      now: NOW,
    });

    expect(marked.shownThresholds).toEqual([]);
    expect(marked.epoch).toBe("credit-2");
  });

  it("shows a missed visit window when no threshold is due", () => {
    const memory = visitMemory({ shownThresholds: [50] });

    expect(decide(memory, 60, { isVisitPending: true })).toBe("visit");
    expect(decide(memory, 60)).toBeNull();
  });
});

describe("the window of a new visit", () => {
  const isDue = (memory: PaywallMemory, percent = 60): boolean =>
    isVisitWindowDue({ memory, percent, now: NOW });

  it("needs half of the balance spent", () => {
    expect(isDue(visitMemory(), 49)).toBe(false);
    expect(isDue(visitMemory(), 50)).toBe(true);
  });

  it("waits more than 24 hours after the last window", () => {
    const atGap = visitMemory({ lastShownAt: NOW - VISIT_WINDOW_GAP_MS });
    const past = visitMemory({ lastShownAt: NOW - VISIT_WINDOW_GAP_MS - 1 });

    expect(isDue(atGap)).toBe(false);
    expect(isDue(past)).toBe(true);
  });
});

describe("an answer cut by the balance", () => {
  const notices = ["Обрезан", "Обрезан, подтвердите почту"];
  const answer = (...texts: string[]) => ({
    role: "assistant",
    parts: texts.map((text) => ({ type: "text", text })),
  });

  it.each(notices)("is known by the last text part «%s»", (notice) => {
    expect(isAnswerCutByBalance(answer("Начало", notice), notices)).toBe(true);
  });

  it("is still cut when a part without text follows the notice", () => {
    const message = {
      role: "assistant",
      parts: [{ type: "text", text: "Обрезан" }, { type: "data-usage" }],
    };

    expect(isAnswerCutByBalance(message, notices)).toBe(true);
  });

  it("is not one that only quotes the notice or goes on after it", () => {
    expect(isAnswerCutByBalance(answer("Обрезан", "дальше"), notices)).toBe(
      false
    );
    expect(isAnswerCutByBalance(answer("Он сказал: Обрезан"), notices)).toBe(
      false
    );
    expect(
      isAnswerCutByBalance({ ...answer("Обрезан"), role: "user" }, notices)
    ).toBe(false);
    expect(isAnswerCutByBalance(undefined, notices)).toBe(false);
  });
});

describe("the question that still waits", () => {
  const notices = ["Отказ", "Обрезан"];
  const message = (id: string, role: string, text: string) => ({
    id,
    role,
    parts: [{ type: "text", text }],
  });
  const question = message("q1", "user", "Вопрос");

  it.each([
    ["alone", []],
    ["refused", [message("a1", "assistant", "Отказ")]],
    ["cut", [message("a1", "assistant", "Обрезан")]],
  ])("is the last one while it is %s", (_, answers) => {
    expect(findWaitingQuestionId([question, ...answers], notices)).toBe("q1");
  });

  it("is gone once answered", () => {
    const answered = [question, message("a1", "assistant", "Ответ")];

    expect(findWaitingQuestionId(answered, notices)).toBeNull();
  });

  it("is the newer one when another was asked", () => {
    const messages = [
      question,
      message("a1", "assistant", "Отказ"),
      message("q2", "user", "Ещё вопрос"),
      message("a2", "assistant", "Ответ"),
    ];

    expect(findWaitingQuestionId(messages, notices)).toBeNull();
    expect(findWaitingQuestionId([], notices)).toBeNull();
  });
});

describe("the refused question, when the payment is over", () => {
  const question = { chatId: "chat", questionId: "q1" };
  const read = (activeChatId: string, waitingQuestionId: string | null) =>
    readQuestionState({ question, activeChatId, waitingQuestionId });

  it("waits while it is the open chat's unanswered last one", () => {
    expect(read("chat", "q1")).toEqual({
      isElsewhere: false,
      isWaiting: true,
    });
  });

  it("is not offered again once answered or followed by another", () => {
    expect(read("chat", null).isWaiting).toBe(false);
    expect(read("chat", "q2").isWaiting).toBe(false);
  });

  it("is elsewhere from another chat", () => {
    expect(read("other", "q1")).toEqual({
      isElsewhere: true,
      isWaiting: false,
    });
  });
});

describe("the heading", () => {
  it("calls the balance over below the cost of a message", () => {
    expect(isBalanceOver(99)).toBe(true);
    expect(isBalanceOver(100)).toBe(false);
  });

  it.each([
    ["threshold_50", 1840, "spent"],
    ["threshold_75", 0, "over"],
    ["banner", 1840, "spent"],
    ["visit", 1840, "visit"],
    ["visit", 0, "over"],
    ["balance_empty", 0, "over"],
    ["balance_empty", 320, "short"],
  ] as const)("for %s with %i left is %s", (trigger, totalMinor, kind) => {
    expect(getHeadingKind({ trigger, totalMinor })).toBe(kind);
  });
});

describe("a cut answer that waited for eligibility", () => {
  const canOpen = (
    overrides: Partial<Parameters<typeof canOpenKeptCut>[0]> = {}
  ): boolean =>
    canOpenKeptCut({
      questionChatId: "chat-1",
      openChatId: "chat-1",
      isBusy: false,
      ...overrides,
    });

  it("opens over its own chat when the user is free", () => {
    expect(canOpen()).toBe(true);
    expect(canOpen({ questionChatId: null })).toBe(true);
  });

  it("stays away from another chat and from a busy user", () => {
    expect(canOpen({ openChatId: "chat-2" })).toBe(false);
    expect(canOpen({ openChatId: null })).toBe(false);
    expect(canOpen({ isBusy: true })).toBe(false);
  });
});
