import { MIN_TEXT_TURN_BALANCE_MINOR } from "@/lib/billing/constants";

/** A pause longer than this with no activity starts a new visit. */
export const VISIT_PAUSE_MS = 30 * 60 * 1000;
/** A new visit shows the window only this long after the last one. */
export const VISIT_WINDOW_GAP_MS = 24 * 60 * 60 * 1000;

const NOTICE_THRESHOLD = 50;
const WARN_THRESHOLD = 75;
const THRESHOLDS = [NOTICE_THRESHOLD, WARN_THRESHOLD] as const;

export type PaywallTrigger =
  | "threshold_50"
  | "threshold_75"
  | "balance_empty"
  | "visit"
  | "banner";

/** What one browser remembers about one account's windows. */
export type PaywallMemory = {
  /** The balance epoch the thresholds below belong to. */
  epoch: string;
  shownThresholds: number[];
  lastShownAt: number | null;
  /** `visitStartedAt` of the visit that showed the last window. */
  lastShownVisit: number | null;
  showCount: number;
  visitStartedAt: number;
  /** 0 until the first activity. */
  lastActivityAt: number;
};

export const EMPTY_PAYWALL_MEMORY: PaywallMemory = {
  epoch: "",
  shownThresholds: [],
  lastShownAt: null,
  lastShownVisit: null,
  showCount: 0,
  visitStartedAt: 0,
  lastActivityAt: 0,
};

/** Records an activity; a long enough pause before it begins a new visit. */
export const touchActivity = (
  memory: PaywallMemory,
  now: number
): { memory: PaywallMemory; isNewVisit: boolean } => {
  const isNewVisit =
    memory.lastActivityAt === 0 || now - memory.lastActivityAt > VISIT_PAUSE_MS;

  return {
    isNewVisit,
    memory: {
      ...memory,
      visitStartedAt: isNewVisit ? now : memory.visitStartedAt,
      lastActivityAt: now,
    },
  };
};

const wasShownThisVisit = (memory: PaywallMemory): boolean =>
  memory.lastShownVisit !== null &&
  memory.lastShownVisit === memory.visitStartedAt;

/** Whether a new visit is a reason to show the window. */
export const isVisitWindowDue = ({
  memory,
  percent,
  now,
}: {
  memory: PaywallMemory;
  percent: number;
  now: number;
}): boolean =>
  percent >= NOTICE_THRESHOLD &&
  !wasShownThisVisit(memory) &&
  (memory.lastShownAt === null ||
    now - memory.lastShownAt > VISIT_WINDOW_GAP_MS);

/** The window an answer leads to, or null. */
export const decideAfterAnswer = ({
  memory,
  percent,
  epoch,
  isVisitPending,
  now,
}: {
  memory: PaywallMemory;
  percent: number;
  epoch: string;
  /** The visit's own window could not be shown yet. */
  isVisitPending: boolean;
  now: number;
}): PaywallTrigger | null => {
  if (wasShownThisVisit(memory)) {
    return null;
  }
  const shown = memory.epoch === epoch ? memory.shownThresholds : [];
  const due = THRESHOLDS.filter(
    (threshold) => percent >= threshold && !shown.includes(threshold)
  ).at(-1);
  if (due !== undefined) {
    return due === WARN_THRESHOLD ? "threshold_75" : "threshold_50";
  }

  return isVisitPending && isVisitWindowDue({ memory, percent, now })
    ? "visit"
    : null;
};

/**
 * Any window marks every threshold already passed as shown. One that only
 * shows a held payment offers nothing, so it is not counted.
 */
export const markShown = (
  memory: PaywallMemory,
  {
    percent,
    epoch,
    now,
    isCounted = true,
  }: { percent: number; epoch: string; now: number; isCounted?: boolean }
): PaywallMemory => {
  const shown = memory.epoch === epoch ? memory.shownThresholds : [];
  const passed = THRESHOLDS.filter((threshold) => percent >= threshold);

  return {
    ...memory,
    epoch,
    shownThresholds: [...new Set([...shown, ...passed])],
    lastShownAt: now,
    lastShownVisit: memory.visitStartedAt,
    showCount: memory.showCount + (isCounted ? 1 : 0),
  };
};

type MessageLike = {
  role: string;
  parts: ReadonlyArray<{ type: string; text?: string }>;
};

/**
 * An answer the balance cut ends with one of the server's two notices, as a
 * text part of its own.
 */
export const isAnswerCutByBalance = (
  message: MessageLike | undefined,
  notices: readonly string[]
): boolean => {
  if (message?.role !== "assistant") {
    return false;
  }
  const lastText = message.parts.findLast((part) => part.type === "text")?.text;

  return lastText !== undefined && notices.includes(lastText);
};

/**
 * The user's last question while it has no answer: nothing follows it but the
 * notices that the balance refused or cut it.
 */
export const findWaitingQuestionId = (
  messages: ReadonlyArray<MessageLike & { id: string }>,
  notices: readonly string[]
): string | null => {
  const index = messages.findLastIndex((message) => message.role === "user");
  if (index === -1) {
    return null;
  }
  const isUnanswered = messages
    .slice(index + 1)
    .every((message) => isAnswerCutByBalance(message, notices));

  return isUnanswered ? messages[index].id : null;
};

/**
 * Where the refused question is now. Elsewhere: its chat is not the open one.
 * Waiting: still the open chat's last question, with no answer. Neither once it
 * was answered: sending it again would replace that answer and charge for it.
 */
export const readQuestionState = ({
  question,
  activeChatId,
  waitingQuestionId,
}: {
  question: { chatId: string; questionId: string } | null;
  activeChatId: string | null;
  waitingQuestionId: string | null;
}): { isElsewhere: boolean; isWaiting: boolean } => {
  const isElsewhere = question !== null && question.chatId !== activeChatId;

  return {
    isElsewhere,
    isWaiting:
      question !== null &&
      !isElsewhere &&
      question.questionId === waitingQuestionId,
  };
};

/** Too little is left to send even a text message. */
export const isBalanceOver = (totalMinor: number): boolean =>
  totalMinor < MIN_TEXT_TURN_BALANCE_MINOR;

/**
 * What the window's heading says: the balance is over, is not enough for the
 * refused request, is mostly spent (a new visit), or has a share spent.
 */
export type PaywallHeadingKind = "over" | "short" | "visit" | "spent";

export const getHeadingKind = ({
  trigger,
  totalMinor,
}: {
  trigger: PaywallTrigger;
  totalMinor: number;
}): PaywallHeadingKind => {
  if (isBalanceOver(totalMinor)) {
    return "over";
  }
  if (trigger === "balance_empty") {
    return "short";
  }

  return trigger === "visit" ? "visit" : "spent";
};

/**
 * Whether a cut answer that waited to learn who may see the window still opens
 * it: by then the user may be in another chat, or busy.
 */
export const canOpenKeptCut = ({
  questionChatId,
  openChatId,
  isBusy,
}: {
  /** Null when the answer had no question. */
  questionChatId: string | null;
  openChatId: string | null;
  isBusy: boolean;
}): boolean =>
  !isBusy && (questionChatId === null || questionChatId === openChatId);
