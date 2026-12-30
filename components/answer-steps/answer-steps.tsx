"use client";

import { useMemo } from "react";

import { hasClaudeThoughtTitles } from "@/lib/ai/claude-thought-titles";
import { getAnswerOutcome } from "@/lib/messages/answer-steps/answer-outcome";
import { buildAnswerSteps } from "@/lib/messages/answer-steps/build-answer-steps";
import type { ChatMessage } from "@/lib/types";

import {
  getEmptyLineView,
  getIsLineWorking,
  getLineView,
  getNewsKey,
} from "./get-line-state";
import { useLineHandover } from "./line-handover";
import { StepsLine } from "./steps-line";
import { useIsQuiet, usePacedView } from "./use-line-timing";

type AnswerStepsProps = {
  parts: ChatMessage["parts"];
  /** The parts of the message's `run-group`. */
  runParts: ChatMessage["parts"];
  /** The message is being received right now. */
  isLoading: boolean;
  /** The model of this message, not the one chosen now. */
  modelId?: string;
  /** The line shown before the answer's message exists. */
  isPlaceholder?: boolean;
};

/** The one line above an answer and the window with its thoughts and steps. */
export function AnswerSteps({
  parts,
  runParts,
  isLoading,
  modelId,
  isPlaceholder = false,
}: AnswerStepsProps) {
  const areThoughtTitles = modelId ? hasClaudeThoughtTitles(modelId) : false;
  const steps = useMemo(
    () =>
      buildAnswerSteps(runParts, { isStreaming: isLoading, areThoughtTitles }),
    [runParts, isLoading, areThoughtTitles]
  );
  const outcome = useMemo(() => getAnswerOutcome(steps), [steps]);
  const isWorking = getIsLineWorking({ parts, runParts, isLoading });
  const handedSince = useLineHandover({ isPlaceholder, isLoading });
  const isQuiet = useIsQuiet(getNewsKey(steps), isWorking, handedSince);
  const target = useMemo(
    () => getLineView({ steps, outcome, isWorking, isQuiet }),
    [steps, outcome, isWorking, isQuiet]
  );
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
      isLoading={isLoading}
      isWorking={isWorking}
      outcome={outcome}
      steps={steps}
      view={view}
    />
  );
}
