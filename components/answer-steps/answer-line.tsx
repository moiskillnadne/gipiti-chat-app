"use client";

import { forwardRef } from "react";

import { PopoverTrigger } from "@/components/ui/popover";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

import type { LineView } from "./get-line-view";
import { LineContent } from "./line-content";

type AnswerLineProps = {
  view: LineView;
  /** A tap on the line opens the window; else it is plain text. */
  canOpen: boolean;
  isOpen: boolean;
  onTriggerBlur: () => void;
};

/** The line itself. Its height never changes with its words. */
export const AnswerLine = forwardRef<HTMLButtonElement, AnswerLineProps>(
  function ForwardedAnswerLine(
    { view, canOpen, isOpen, onTriggerBlur },
    triggerRef
  ) {
    const t = useTranslations("chat.answerSteps");
    const text = t(view.message.key, view.message.values);
    const warning = view.warning
      ? t(view.warning.key, view.warning.values)
      : null;

    return (
      <>
        <div
          className={cn(
            "relative flex h-6 w-fit max-w-full items-center text-ink-3 text-sm",
            view.isWarning && "text-warn-ink"
          )}
          data-testid="answer-steps-line"
        >
          <span
            // With a button over it, the button says the words.
            aria-hidden={canOpen ? true : undefined}
            className="flex min-w-0 items-center gap-2"
          >
            <LineContent
              hasArrow={canOpen && !view.isWorking}
              isLit={view.isLit && !isOpen}
              text={text}
              view={view}
            />
          </span>
          {canOpen && (
            <PopoverTrigger asChild>
              <button
                aria-expanded={isOpen}
                aria-haspopup="dialog"
                className="-inset-x-1 -inset-y-2.5 absolute cursor-pointer rounded-md [-webkit-tap-highlight-color:transparent]"
                data-testid="answer-steps-trigger"
                onBlur={onTriggerBlur}
                ref={triggerRef}
                type="button"
              >
                <span className="sr-only">{`${text}. ${t("a11y.open")}`}</span>
              </button>
            </PopoverTrigger>
          )}
        </div>
        {warning && (
          <p
            className="text-sm text-warn-ink"
            data-testid="answer-steps-warning"
          >
            {warning}
          </p>
        )}
      </>
    );
  }
);
