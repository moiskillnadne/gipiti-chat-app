"use client";

import { useReducedMotion } from "framer-motion";
import { ArrowDown } from "lucide-react";
import { useState } from "react";
import { useStickToBottom } from "use-stick-to-bottom";
import { AnimatedHeight } from "@/components/ui/animated-height";
import { SheetCard } from "@/components/ui/bottom-sheet/sheet-card";
import { resolveScrollBehavior } from "@/lib/dom/scroll-behavior";
import { useTranslations } from "@/lib/i18n/translate";
import type { AnswerStep } from "@/lib/messages/answer-steps/types";

import type { AnswerState } from "./get-line-state";
import { StepChain } from "./step-chain";
import { WindowFooter } from "./window-footer";

type WindowBodyProps = {
  steps: AnswerStep[];
  isLoading: boolean;
  isWorking: boolean;
  isWatched: boolean;
  isSheet: boolean;
  answerState: AnswerState;
  onShow: () => void;
};

/** The scrolling chain of steps: it follows the current one until scrolled up. */
export function WindowBody({
  steps,
  isLoading,
  isWorking,
  isWatched,
  isSheet,
  answerState,
  onShow,
}: WindowBodyProps) {
  const t = useTranslations("chat.answerSteps");
  const scrollBehavior = resolveScrollBehavior("smooth", useReducedMotion());
  // A finished answer is read from its first step.
  const [initial] = useState(() => (isLoading ? ("instant" as const) : false));
  const { scrollRef, contentRef, isAtBottom, scrollToBottom } =
    useStickToBottom({ initial, resize: scrollBehavior });
  const chain = <StepChain isWorking={isWorking} steps={steps} />;

  return (
    <>
      <div className="relative flex min-h-0 flex-col">
        <div
          className="min-h-0 overflow-y-auto overscroll-contain"
          data-testid="answer-steps-scroll"
          ref={scrollRef}
        >
          <div ref={contentRef}>
            <AnimatedHeight>
              {isSheet ? (
                <div className="px-3.5">
                  <SheetCard className="p-3.5">{chain}</SheetCard>
                </div>
              ) : (
                <div className="px-4 pt-1 pb-4">{chain}</div>
              )}
            </AnimatedHeight>
          </div>
        </div>
        {isLoading && !isAtBottom && (
          <button
            aria-label={t("window.toCurrentStep")}
            className="-translate-x-1/2 absolute bottom-2 left-1/2 flex size-11 cursor-pointer items-center justify-center rounded-full border border-rule bg-white text-ink shadow-md"
            onClick={() => scrollToBottom(scrollBehavior)}
            type="button"
          >
            <ArrowDown aria-hidden="true" className="size-4" />
          </button>
        )}
      </div>
      {isWatched && answerState && (
        <WindowFooter answerState={answerState} onShow={onShow} />
      )}
    </>
  );
}
