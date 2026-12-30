"use client";

import { Popover } from "@/components/ui/popover";
import type { AnswerOutcome } from "@/lib/messages/answer-steps/answer-outcome";
import type { AnswerStep } from "@/lib/messages/answer-steps/types";

import { AnswerLine } from "./answer-line";
import type { LineView } from "./get-line-state";
import { StepsWindow } from "./steps-window";
import { useStepsWindow } from "./use-steps-window";

type StepsLineProps = {
  view: LineView;
  steps: AnswerStep[];
  outcome: AnswerOutcome | null;
  isLoading: boolean;
  isWorking: boolean;
};

/** A line that is there, with the window it opens. */
export function StepsLine({
  view,
  steps,
  outcome,
  isLoading,
  isWorking,
}: StepsLineProps) {
  const stepsWindow = useStepsWindow(isLoading);
  const { isOpen, shell } = stepsWindow;
  // An open window keeps its button: the line may have nothing more to open.
  const canOpen =
    steps.length > 0 && (isOpen || isWorking || outcome?.hasDetails !== false);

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
          ref={stepsWindow.triggerRef}
          view={view}
        />
        {shell && (
          <StepsWindow
            isLoading={isLoading}
            isWorking={isWorking}
            steps={steps}
            stepsWindow={stepsWindow}
          />
        )}
      </Popover>
    </div>
  );
}
