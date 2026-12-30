"use client";

import { type MutableRefObject, type RefObject, useRef, useState } from "react";
import { track } from "@/client/shared/analytics/analytics";
import type { InputModality } from "@/components/ui/bottom-sheet/use-input-modality";

/** The `md` breakpoint: a sheet below it, as `useIsMobile` has it. */
const PHONE_QUERY = "(max-width: 767px)";

/** With less room than this under the line, the popover may open upward. */
const MIN_ROOM_BELOW = 320;

export type WindowShell =
  | { type: "sheet" }
  | { type: "popover"; side: "top" | "bottom"; boundary: Element | null };

const SCROLLING = /auto|scroll/;

const findScroller = (element: HTMLElement): HTMLElement | null => {
  let parent = element.parentElement;
  while (parent && !SCROLLING.test(getComputedStyle(parent).overflowY)) {
    parent = parent.parentElement;
  }
  return parent;
};

/** Chosen at the tap: `useIsMobile` would be wrong for the first frame. */
const chooseShell = (line: HTMLElement | null): WindowShell => {
  if (window.matchMedia(PHONE_QUERY).matches) {
    return { type: "sheet" };
  }
  // The scrolling list of messages, which ends where the composer begins.
  const boundary = line ? findScroller(line) : null;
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
  /** Held from the opening until the focus has left the line again. */
  isButtonKept: boolean;
  /** Filled by `InputModalityWatch` while the window is open. */
  modalityRef: MutableRefObject<MutableRefObject<InputModality> | null>;
  /** The window is gone; `shouldRestore` when nothing else took the focus. */
  settleFocus: (shouldRestore: boolean) => void;
  onTriggerBlur: () => void;
  showAnswer: () => void;
};

export const useStepsWindow = (isLoading: boolean): StepsWindowState => {
  const lineRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [shell, setShell] = useState<WindowShell | null>(null);
  const [isWatched, setIsWatched] = useState(false);
  const [isButtonKept, setIsButtonKept] = useState(false);
  const modalityRef = useRef<MutableRefObject<InputModality> | null>(null);

  if (isOpen && isLoading && !isWatched) {
    setIsWatched(true);
  }

  const onOpenChange = (nextIsOpen: boolean): void => {
    setIsOpen(nextIsOpen);
    if (!nextIsOpen) {
      return;
    }
    setIsButtonKept(true);
    setShell(chooseShell(lineRef.current));
    setIsWatched(isLoading);
    track("answer_steps_opened", { isWorking: isLoading });
  };

  const settleFocus = (shouldRestore: boolean): void => {
    if (shouldRestore) {
      const options: FocusOptions & { focusVisible?: boolean } = {
        preventScroll: true,
      };
      // No ring on the line after a tap.
      if (modalityRef.current?.current !== "key") {
        options.focusVisible = false;
      }
      triggerRef.current?.focus(options);
    }
    if (document.activeElement !== triggerRef.current) {
      setIsButtonKept(false);
    }
  };

  const onTriggerBlur = (): void => {
    // The focus that moves into an opening window keeps the button.
    if (!isOpen) {
      setIsButtonKept(false);
    }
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
    isButtonKept: isButtonKept || isOpen,
    modalityRef,
    settleFocus,
    onTriggerBlur,
    showAnswer,
  };
};
