"use client";

import { X } from "lucide-react";
import { useRef } from "react";

import { COMPOSER_POPOVER_CLASS_NAME } from "@/components/composer/popover-class-name";
import { BottomSheet } from "@/components/ui/bottom-sheet/bottom-sheet";
import { SheetHeader } from "@/components/ui/bottom-sheet/sheet-header";
import { PopoverContent } from "@/components/ui/popover";
import { useTranslations } from "@/lib/i18n/translate";
import type { AnswerStep } from "@/lib/messages/answer-steps/types";
import { cn } from "@/lib/utils";

import type { AnswerState } from "./get-line-state";
import { ChatLinkFollowContext } from "./step-chat-list";
import type { StepsWindowState } from "./use-steps-window";
import { WindowBody } from "./window-body";

const NO_TRIGGER = { current: null };

type StepsWindowProps = {
  stepsWindow: StepsWindowState;
  steps: AnswerStep[];
  isLoading: boolean;
  isWorking: boolean;
  answerState: AnswerState;
};

/** «Ход ответа»: a bottom sheet on phones, a popover on wider screens. */
export function StepsWindow({
  stepsWindow,
  steps,
  isLoading,
  isWorking,
  answerState,
}: StepsWindowProps) {
  const t = useTranslations("chat.answerSteps");
  const contentRef = useRef<HTMLDivElement>(null);
  const { shell, isOpen, onOpenChange, settleFocus } = stepsWindow;

  if (!shell) {
    return null;
  }

  const body = (
    <WindowBody
      answerState={answerState}
      isLoading={isLoading}
      isSheet={shell.type === "sheet"}
      isWatched={stepsWindow.isWatched}
      isWorking={isWorking}
      onShow={stepsWindow.showAnswer}
      steps={steps}
    />
  );

  if (shell.type === "sheet") {
    return (
      <BottomSheet
        isOpen={isOpen}
        // The sheet's own focus would scroll the chat to the line.
        onClosed={() => settleFocus(true)}
        onOpenChange={onOpenChange}
        title={t("window.title")}
        triggerRef={NO_TRIGGER}
      >
        <div
          className="flex max-h-(--sheet-max-height) min-h-0 flex-col pb-(--sheet-bottom-space)"
          data-testid="answer-steps-window"
        >
          <SheetHeader
            buttonLabel={t("window.close")}
            isDeeper={false}
            onButtonClick={() => onOpenChange(false)}
            title={t("window.title")}
          />
          {/* The sheet covers the page a chat link leads to. */}
          <ChatLinkFollowContext.Provider value={() => onOpenChange(false)}>
            {body}
          </ChatLinkFollowContext.Provider>
        </div>
      </BottomSheet>
    );
  }

  return (
    <PopoverContent
      align="start"
      // The anchor is the button, 4 px wider and 10 px taller than the line each
      // way: 8 px from the line and 12 px to its left.
      alignOffset={-8}
      aria-label={t("window.title")}
      // The side is chosen at the tap: a growing window must not jump over.
      avoidCollisions={false}
      className={cn(
        COMPOSER_POPOVER_CLASS_NAME,
        "flex max-h-[min(500px,var(--radix-popover-content-available-height))] w-max min-w-60 max-w-[min(440px,var(--radix-popover-content-available-width))] flex-col"
      )}
      collisionBoundary={shell.boundary}
      collisionPadding={8}
      data-testid="answer-steps-window"
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        const focused = document.activeElement;
        // A tap on another field has moved the focus there: leave it.
        const isFocusLost =
          !focused ||
          focused === document.body ||
          contentRef.current?.contains(focused);
        settleFocus(Boolean(isFocusLost));
      }}
      ref={contentRef}
      side={shell.side}
      sideOffset={-2}
    >
      <div className="flex flex-none items-center justify-between gap-3 py-1 pr-1 pl-4">
        <h2 className="font-semibold text-ink text-sm">{t("window.title")}</h2>
        <button
          aria-label={t("window.close")}
          className="flex pointer-coarse:size-11 size-9 flex-none cursor-pointer items-center justify-center rounded-full text-ink-3 hover:text-ink"
          onClick={() => onOpenChange(false)}
          type="button"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      {body}
    </PopoverContent>
  );
}
