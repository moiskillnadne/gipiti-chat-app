"use client";

import { useEffect, useRef, useState } from "react";

import { LazyResponse } from "@/components/elements/lazy-response";
import { useTranslations } from "@/lib/i18n/translate";
import { cn } from "@/lib/utils";

/** Six lines of 20 px, the height of `max-h-30`. */
const FOLDED_HEIGHT = 120;

/** A thought's reasoning: six lines, then the rest on request. */
export function ThoughtText({ text }: { text: string }) {
  const t = useTranslations("chat.answerSteps");
  const innerRef = useRef<HTMLDivElement>(null);
  const [isLong, setIsLong] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    const inner = innerRef.current;
    if (!inner) {
      return;
    }
    const observer = new ResizeObserver(() =>
      setIsLong(inner.offsetHeight > FOLDED_HEIGHT)
    );
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div
        className={cn(
          "overflow-hidden text-ink-2 text-sm leading-5",
          !isExpanded && "max-h-30"
        )}
        data-testid="answer-step-thought"
      >
        <div ref={innerRef}>
          <LazyResponse className="grid gap-2">{text}</LazyResponse>
        </div>
      </div>
      {isLong && (
        <button
          aria-expanded={isExpanded}
          className="min-h-11 cursor-pointer text-ink-3 text-sm underline-offset-2 hover:underline"
          onClick={() => setIsExpanded(!isExpanded)}
          type="button"
        >
          <span key={isExpanded ? "collapse" : "show"}>
            {t(isExpanded ? "window.collapseThought" : "window.showThought")}
          </span>
        </button>
      )}
    </>
  );
}
