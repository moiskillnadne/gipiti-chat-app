"use client";

import { useContext, useMemo, useRef } from "react";

import { ProjectContext } from "@/contexts/project-context";

import { hasClaudeThoughtTitles } from "@/lib/ai/claude-thought-titles";
import { getAnswerOutcome } from "@/lib/messages/answer-steps/answer-outcome";
import { buildAnswerSteps } from "@/lib/messages/answer-steps/build-answer-steps";
import type { ChatMessage } from "@/lib/types";

import { ANSWER_SETTLE_MS, STILL_THINKING_MS } from "./create-stillness-watch";
import { getAnswerState, getLineActivity } from "./get-line-state";
import {
  getEmptyLineView,
  getNewsKey,
  getTargetView,
  type LiveWords,
} from "./get-line-view";
import { useLineHandover } from "./line-handover";
import { StepsLine } from "./steps-line";
import { useIsStill, usePacedView } from "./use-line-timing";

type AnswerStepsProps = {
  parts: ChatMessage["parts"];
  /** The parts of the message's `run-group`. */
  runParts: ChatMessage["parts"];
  /** The message is being received right now. */
  isLoading: boolean;
  /** Its turn ended as it should: no stop, error or lost connection. */
  isFinished?: boolean;
  /** The model of this message, not the one chosen now. */
  modelId?: string;
  /** The line shown before the answer's message exists. */
  isPlaceholder?: boolean;
};

/** The one line of an answer and the window with its thoughts and steps. */
export function AnswerSteps({
  parts,
  runParts,
  isLoading,
  isFinished = false,
  modelId,
  isPlaceholder = false,
}: AnswerStepsProps) {
  const areThoughtTitles = modelId ? hasClaudeThoughtTitles(modelId) : false;
  // For a look into past chats that has no result to say it yet.
  const isInProject = !!useContext(ProjectContext)?.currentProjectId;
  const chatScope = isInProject ? "project" : "account";
  const steps = useMemo(
    () =>
      buildAnswerSteps(runParts, {
        isStreaming: isLoading,
        areThoughtTitles,
        chatScope,
      }),
    [runParts, isLoading, areThoughtTitles, chatScope]
  );
  const outcome = useMemo(() => getAnswerOutcome(steps), [steps]);
  const activity = getLineActivity({ parts, runParts, isLoading });
  const isWorking = activity === "working";
  const handedSince = useLineHandover({ isPlaceholder, isLoading });
  const isQuiet = useIsStill(
    getNewsKey(steps),
    isWorking,
    STILL_THINKING_MS,
    handedSince
  );
  const isSettled = useIsStill(
    String(runParts.length),
    activity === "answering",
    ANSWER_SETTLE_MS
  );
  const lastLiveRef = useRef<LiveWords | null>(null);
  const target = useMemo(() => {
    const view = getTargetView({
      activity,
      isSettled,
      partCount: runParts.length,
      lastLive: lastLiveRef.current,
      steps,
      outcome,
      isQuiet,
    });
    if (activity === "working") {
      lastLiveRef.current = view && { view, partCount: runParts.length };
    }
    return view;
  }, [activity, isSettled, runParts, steps, outcome, isQuiet]);
  const view = usePacedView(
    target,
    // What the placeholder line said; it never knows of a step.
    handedSince === null
      ? null
      : { value: getEmptyLineView(isQuiet), since: handedSince }
  );

  if (!view) {
    return null;
  }

  return (
    <StepsLine
      answerState={getAnswerState({ activity, isSettled, isFinished })}
      hasDetails={outcome?.hasDetails !== false}
      isLoading={isLoading}
      isWorking={isWorking}
      steps={steps}
      view={view}
    />
  );
}
