"use client";

import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";

import { cn } from "@/lib/utils";
import type { VoiceTextSegments } from "./voice-text-merge";
import {
  COMPOSER_TEXTAREA_TYPOGRAPHY,
  fitTextareaToContent,
} from "./voice-textarea";

/** Closer to the end than this counts as being at the end. */
const END_TOLERANCE_PX = 4;

type VoiceLiveTextProps = {
  segments: VoiceTextSegments;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
};

/**
 * The composer text while dictating, drawn over the (transparent, read-only)
 * textarea: a textarea cannot colour a range, so settled words are ink and the
 * unsettled tail is grey here. It also keeps the textarea sized to the text and
 * scrolled to its end, and the two scroll positions equal.
 */
export function VoiceLiveText({ segments, textareaRef }: VoiceLiveTextProps) {
  const innerRef = useRef<HTMLDivElement>(null);
  // Follow the end of the text only while the user has not scrolled up.
  const isFollowingEndRef = useRef(true);
  const { inkBefore, committed, interim, inkAfter } = segments;

  // Runs on each text change: size first, then follow the end if asked, then copy the scroll.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the text is the trigger
  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }
    fitTextareaToContent(textarea);
    if (isFollowingEndRef.current) {
      textarea.scrollTop = textarea.scrollHeight;
    }
    if (innerRef.current) {
      innerRef.current.style.transform = `translateY(${-textarea.scrollTop}px)`;
    }
  }, [textareaRef, inkBefore, committed, interim, inkAfter]);

  // The user may wheel-scroll a long dictation.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) {
      return;
    }
    const syncScroll = () => {
      isFollowingEndRef.current =
        textarea.scrollHeight - textarea.scrollTop - textarea.clientHeight <=
        END_TOLERANCE_PX;
      if (innerRef.current) {
        innerRef.current.style.transform = `translateY(${-textarea.scrollTop}px)`;
      }
    };
    textarea.addEventListener("scroll", syncScroll);

    return () => {
      textarea.removeEventListener("scroll", syncScroll);
      // The textarea shows its own value again; size it to that one.
      requestAnimationFrame(() => fitTextareaToContent(textarea));
    };
  }, [textareaRef]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      data-testid="voice-live-text"
    >
      <div
        className={cn(
          COMPOSER_TEXTAREA_TYPOGRAPHY,
          "whitespace-pre-wrap break-words text-ink"
        )}
        ref={innerRef}
      >
        {inkBefore}
        {committed}
        <span className="text-ink-3">{interim}</span>
        {inkAfter}
      </div>
    </div>
  );
}
