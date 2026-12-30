"use client";

import { Popover } from "@/components/ui/popover";
import type { AnswerStep } from "@/lib/messages/answer-steps/types";

import { AnswerLine } from "./answer-line";
import type { AnswerState } from "./get-line-state";
import { getCanOpen, type LineView } from "./get-line-view";
import { InputModalityWatch } from "./input-modality-watch";
import { StepsWindow } from "./steps-window";
import { useDelayedReady } from "./use-line-timing";
import { useStepsWindow } from "./use-steps-window";

type StepsLineProps = {
  view: LineView;
  steps: AnswerStep[];
  /** A finished line has something a tap can show. */
  hasDetails: boolean;
  isLoading: boolean;
  isWorking: boolean;
  answerState: AnswerState;
};

/** A line that is there, with the window it opens. */
export function StepsLine({
  view,
  steps,
  hasDetails,
  isLoading,
  isWorking,
  answerState,
}: StepsLineProps) {
  const stepsWindow = useStepsWindow(isLoading);
  const { isOpen, shell } = stepsWindow;
  const shownAnswerState = useDelayedReady(answerState, "ready");
  const canOpen = getCanOpen({
    stepCount: steps.length,
    isButtonKept: stepsWindow.isButtonKept,
    isWorking,
    hasDetails,
  });

  return (
    <div
      // The list of messages is a log: the words of the line are not read out.
      aria-live="off"
      className="md:not-last:-mb-2 flex w-full min-w-0 flex-col gap-1"
      data-testid="answer-steps"
      ref={stepsWindow.lineRef}
    >
      <Popover
        onOpenChange={stepsWindow.onOpenChange}
        open={isOpen && shell?.type === "popover"}
      >
        <AnswerLine
          canOpen={canOpen}
          isOpen={isOpen}
          onTriggerBlur={stepsWindow.onTriggerBlur}
          ref={stepsWindow.triggerRef}
          view={view}
        />
        {shell && (
          <StepsWindow
            answerState={shownAnswerState}
            isLoading={isLoading}
            isWorking={isWorking}
            steps={steps}
            stepsWindow={stepsWindow}
          />
        )}
      </Popover>
      {isOpen && (
        <InputModalityWatch
          elementRef={stepsWindow.lineRef}
          targetRef={stepsWindow.modalityRef}
        />
      )}
    </div>
  );
}
