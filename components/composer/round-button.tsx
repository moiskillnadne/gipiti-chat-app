import { type ComponentPropsWithoutRef, forwardRef } from "react";

import { cn } from "@/lib/utils";

/** 36 px, or 44 px for a finger. */
export const ROUND_SIZE_CLASS =
  "size-9 max-md:size-11 [@media(hover:none)]:size-11";

const PRESS_CLASS =
  "transition-[background-color,color,transform] duration-150 ease-canon active:scale-[0.96] disabled:active:scale-100 aria-disabled:active:scale-100";

export type RoundTone = "soft" | "ink" | "citrus" | "bare";

const TONE_CLASSES: Readonly<Record<RoundTone, string>> = {
  soft: "bg-paper-2 text-ink hover:bg-paper-3 aria-disabled:hover:bg-paper-2",
  ink: "bg-ink text-paper hover:bg-ink-2 aria-disabled:hover:bg-ink",
  citrus: "bg-citrus text-ink hover:brightness-95",
  /** The circle is drawn by the slot under the button. */
  bare: "bg-transparent",
};

export const getRoundClassName = (tone: RoundTone): string =>
  cn(
    "relative inline-flex shrink-0 items-center justify-center rounded-full [-webkit-tap-highlight-color:transparent]",
    "disabled:cursor-not-allowed aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
    ROUND_SIZE_CLASS,
    PRESS_CLASS,
    TONE_CLASSES[tone]
  );

type RoundButtonProps = ComponentPropsWithoutRef<"button"> & {
  tone?: RoundTone;
};

/** The composer's round button. */
export const RoundButton = forwardRef<HTMLButtonElement, RoundButtonProps>(
  function ForwardedRoundButton(
    { tone = "soft", className, type = "button", ...rest },
    ref
  ) {
    return (
      <button
        className={cn(getRoundClassName(tone), className)}
        ref={ref}
        type={type}
        {...rest}
      />
    );
  }
);
