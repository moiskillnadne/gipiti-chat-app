"use client";

import { motion } from "framer-motion";
import { type KeyboardEvent, useId } from "react";

import { cn } from "@/lib/utils";

type Segment<Value extends string> = { value: Value; label: string };

type SlidingSegmentsProps<Value extends string> = {
  segments: readonly Segment<Value>[];
  /** undefined: none is chosen. */
  value: Value | undefined;
  onChange: (value: Value) => void;
  ariaLabel: string;
  /** Tabs switch what is shown below; a choice sets a value. */
  semantics: "tabs" | "choice";
  isPhone: boolean;
  className?: string;
};

const ARROW_STEPS: Readonly<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/** Segmented control; the white pill slides between segments. */
export function SlidingSegments<Value extends string>({
  segments,
  value,
  onChange,
  ariaLabel,
  semantics,
  isPhone,
  className,
}: SlidingSegmentsProps<Value>) {
  // One pill per control: a second mounted one must not share its layout.
  const pillLayoutId = `sliding-segment-${useId()}`;
  const isChoice = semantics === "choice";
  const activeIndex = segments.findIndex((segment) => segment.value === value);

  // A radio group is one tab stop: the arrows move and choose inside it.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = ARROW_STEPS[event.key];
    if (!(isChoice && step)) {
      return;
    }
    event.preventDefault();
    const nextIndex =
      (Math.max(activeIndex, 0) + step + segments.length) % segments.length;
    onChange(segments[nextIndex].value);
    event.currentTarget.querySelectorAll("button")[nextIndex]?.focus();
  };

  return (
    <div
      aria-label={ariaLabel}
      className={cn("flex gap-0.5 rounded-full bg-paper-2 p-[3px]", className)}
      onKeyDown={handleKeyDown}
      role={isChoice ? "radiogroup" : "tablist"}
    >
      {segments.map((segment, index) => {
        const isActive = index === activeIndex;
        return (
          <button
            aria-checked={isChoice ? isActive : undefined}
            aria-selected={isChoice ? undefined : isActive}
            className={cn(
              "relative min-w-0 flex-1 whitespace-nowrap rounded-full px-2 font-medium focus-visible:outline-offset-[-2px] transition-colors duration-150 ease-out [-webkit-tap-highlight-color:transparent]",
              isPhone ? "h-11 text-[14px]" : "h-[30px] text-[12.5px]",
              isActive ? "text-ink" : "text-ink-2"
            )}
            key={segment.value}
            onClick={() => onChange(segment.value)}
            role={isChoice ? "radio" : "tab"}
            tabIndex={
              isChoice && index !== Math.max(activeIndex, 0) ? -1 : undefined
            }
            type="button"
          >
            {isActive ? (
              <motion.span
                className="absolute inset-0 rounded-full bg-white shadow-sm"
                layoutId={pillLayoutId}
                transition={{ type: "spring", duration: 0.4, bounce: 0 }}
              />
            ) : null}
            <span className="relative">{segment.label}</span>
          </button>
        );
      })}
    </div>
  );
}
