"use client";

import { AnimatePresence } from "framer-motion";
import { useMemo } from "react";

import { useTranslations } from "@/lib/i18n/translate";
import { assignSites } from "@/lib/messages/answer-steps/assign-sites";
import { groupSteps } from "@/lib/messages/answer-steps/group-steps";
import { THINKING_MESSAGE } from "@/lib/messages/answer-steps/step-live-text";
import type { AnswerStep } from "@/lib/messages/answer-steps/types";

import { ChainRow, ThoughtDot } from "./chain-row";
import { StepGroupRow } from "./step-group-row";
import { StepRow } from "./step-row";

/** The steps in order, joined by a thread from the first mark to the last. */
export function StepChain({
  steps,
  isWorking,
}: {
  steps: AnswerStep[];
  isWorking: boolean;
}) {
  const t = useTranslations("chat.answerSteps");
  const items = useMemo(() => groupSteps(steps), [steps]);
  const { byStep } = useMemo(() => assignSites(steps), [steps]);
  // Between two steps the model thinks: the window says so where it happens.
  const isBetweenSteps =
    isWorking && !steps.some((step) => step.status === "active");

  return (
    <ol className="flex flex-col">
      {/* Steps that arrive while the window is open fade in. */}
      <AnimatePresence initial={false}>
        {items.map((item) =>
          item.type === "group" ? (
            <StepGroupRow group={item} key={item.key} sites={byStep} />
          ) : (
            <StepRow
              key={item.step.key}
              sites={byStep.get(item.step.key)}
              step={item.step}
            />
          )
        )}
        {isBetweenSteps && (
          <ChainRow key="thinking" mark={<ThoughtDot isActive />}>
            <p className="text-ink-2 text-sm leading-5">
              <span className="animate-steps-light">
                {t(THINKING_MESSAGE.key)}
              </span>
            </p>
          </ChainRow>
        )}
      </AnimatePresence>
    </ol>
  );
}
