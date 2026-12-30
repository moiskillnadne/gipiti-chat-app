import type { AnswerOutcome } from "@/lib/messages/answer-steps/answer-outcome";
import type { AnswerStepsMessage } from "@/lib/messages/answer-steps/message-keys";
import {
  getLiveText,
  STILL_THINKING_MESSAGE,
  THINKING_MESSAGE,
} from "@/lib/messages/answer-steps/step-live-text";
import type { AnswerSite, AnswerStep } from "@/lib/messages/answer-steps/types";

import type { LineActivity } from "./get-line-state";

/** Changes whenever there is news from the model. */
export const getNewsKey = (steps: readonly AnswerStep[]): string =>
  steps
    .map((step) => {
      const size = step.kind === "thought" ? step.text.length : 0;
      return `${step.key}:${step.status}:${size}`;
    })
    .join("|");

export type LineView = {
  /** Equal views swap nothing. */
  key: string;
  message: AnswerStepsMessage;
  isWorking: boolean;
  /** The light runs over the words. */
  isLit: boolean;
  isWarning: boolean;
  /** The second line. */
  warning: AnswerStepsMessage | null;
  sites: AnswerSite[];
};

export type LineViewInput = {
  steps: readonly AnswerStep[];
  outcome: AnswerOutcome | null;
  isWorking: boolean;
  /** No news for a while. */
  isQuiet: boolean;
};

const toKey = ({ key, values }: AnswerStepsMessage): string =>
  `${key}:${Object.values(values ?? {}).join(":")}`;

/** What the line shows; null when there is no line. */
export const getLineView = ({
  steps,
  outcome,
  isWorking,
  isQuiet,
}: LineViewInput): LineView | null => {
  if (isWorking) {
    const live = getLiveText(steps);
    const message =
      isQuiet && live.key === THINKING_MESSAGE.key
        ? STILL_THINKING_MESSAGE
        : live;
    return {
      key: toKey(message),
      message,
      isWorking,
      isLit: true,
      isWarning: false,
      warning: null,
      sites: [],
    };
  }
  if (!outcome) {
    return null;
  }
  return {
    key: toKey(outcome.message),
    message: outcome.message,
    isWorking,
    isLit: false,
    isWarning: outcome.tone === "warning",
    warning: outcome.warning,
    sites: outcome.sites,
  };
};

export type TargetViewInput = Omit<LineViewInput, "isWorking"> & {
  activity: LineActivity;
  isSettled: boolean;
  /** How many parts the run group has now. */
  partCount: number;
  /** The last thing the line said while the model worked. */
  lastLive: LiveWords | null;
};

export type LiveWords = {
  view: LineView;
  /** The parts of the run group when it was said. */
  partCount: number;
};

/**
 * The view the line should come to. Text after a step may be a remark before
 * the next one, so the live words stay, unlit, until it has settled.
 */
export const getTargetView = ({
  activity,
  isSettled,
  partCount,
  lastLive,
  ...input
}: TargetViewInput): LineView | null => {
  const isUnsettled = activity === "answering" && !isSettled;
  // Words older than the last step are not held.
  if (isUnsettled && lastLive?.partCount === partCount && partCount > 0) {
    return { ...lastLive.view, isLit: false };
  }
  return getLineView({ ...input, isWorking: activity === "working" });
};

/** Whether a tap on the line opens the window. */
export const getCanOpen = ({
  stepCount,
  isButtonKept,
  isWorking,
  hasDetails,
}: {
  stepCount: number;
  /** The window is open, or the focus it gave back is still on the line. */
  isButtonKept: boolean;
  isWorking: boolean;
  hasDetails: boolean;
}): boolean => stepCount > 0 && (isButtonKept || isWorking || hasDetails);

/** What the line says before there is anything to say it about. */
export const getEmptyLineView = (isQuiet: boolean): LineView => {
  const message = isQuiet ? STILL_THINKING_MESSAGE : THINKING_MESSAGE;

  return {
    key: toKey(message),
    message,
    isWorking: true,
    isLit: true,
    isWarning: false,
    warning: null,
    sites: [],
  };
};
