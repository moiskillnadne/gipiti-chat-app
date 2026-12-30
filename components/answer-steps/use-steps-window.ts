"use client";

import { type RefObject, useRef, useState } from "react";
import { track } from "@/client/shared/analytics/analytics";
import { useInputModality } from "@/components/ui/bottom-sheet/use-input-modality";

/** The `md` breakpoint: a sheet below it, as `useIsMobile` has it. */
const PHONE_QUERY = "(max-width: 767px)";

/** With less room than this under the line, the popover may open upward. */
const MIN_ROOM_BELOW = 320;

export type WindowShell =
  | { type: "sheet" }
  | { type: "popover"; side: "top" | "bottom"; boundary: Element | null };

/** Chosen at the tap: `useIsMobile` would be wrong for the first frame. */
const chooseShell = (line: HTMLElement | null): WindowShell => {
  if (window.matchMedia(PHONE_QUERY).matches) {
    return { type: "sheet" };
  }
  // The scrolling list of messages, which ends where the composer begins.
  const boundary = line?.closest("[data-answer-scroll]") ?? null;
  const room = boundary?.getBoundingClientRect();
  const anchor = line?.getBoundingClientRect();
  if (!(room && anchor)) {
    return { type: "popover", side: "bottom", boundary };
  }
  const below = room.bottom - anchor.bottom;
  const isUpward = below < MIN_ROOM_BELOW && anchor.top - room.top > below;

  return { type: "popover", side: isUpward ? "top" : "bottom", boundary };
};

export type StepsWindowState = {
  lineRef: RefObject<HTMLDivElement>;
  triggerRef: RefObject<HTMLButtonElement>;
  isOpen: boolean;
  /** Stays after closing, so that the window can animate out. */
  shell: WindowShell | null;
  /** The model was still working while this opening lasted. */
  isWatched: boolean;
  onOpenChange: (isOpen: boolean) => void;
  restoreFocus: () => void;
  showAnswer: () => void;
};

export const useStepsWindow = (isLoading: boolean): StepsWindowState => {
  const lineRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [shell, setShell] = useState<WindowShell | null>(null);
  const [isWatched, setIsWatched] = useState(false);
  const modalityRef = useInputModality(lineRef);

  if (isOpen && isLoading && !isWatched) {
    setIsWatched(true);
  }

  const onOpenChange = (nextIsOpen: boolean): void => {
    setIsOpen(nextIsOpen);
    if (!nextIsOpen) {
      return;
    }
    setShell(chooseShell(lineRef.current));
    setIsWatched(isLoading);
    track("answer_steps_opened", { isWorking: isLoading });
  };

  const restoreFocus = (): void => {
    const options: FocusOptions & { focusVisible?: boolean } = {
      preventScroll: true,
    };
    // No ring on the line after a tap.
    if (modalityRef.current === "pointer") {
      options.focusVisible = false;
    }
    triggerRef.current?.focus(options);
  };

  const showAnswer = (): void => {
    setIsOpen(false);
    lineRef.current?.scrollIntoView({ block: "nearest" });
  };

  return {
    lineRef,
    triggerRef,
    isOpen,
    shell,
    isWatched,
    onOpenChange,
    restoreFocus,
    showAnswer,
  };
};
