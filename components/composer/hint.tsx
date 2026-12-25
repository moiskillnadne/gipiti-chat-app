import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type HintProps = {
  /** The hint's phrases, side by side. */
  lines: string[];
  /** Which edge of the button the chip lines up with. */
  align?: "start" | "end";
  /** For a button that takes the focus on its own: no chip on focus. */
  isHoverOnly?: boolean;
  children: ReactNode;
};

/**
 * The keys of a button, shown above it on hover and keyboard focus; never on
 * touch. CSS only: a Radix tooltip would take the Esc of a dictation.
 */
export function Hint({
  lines,
  align = "end",
  isHoverOnly = false,
  children,
}: HintProps) {
  return (
    <span className="group/hint relative inline-flex">
      {children}
      {lines.length === 0 ? null : (
        <span
          aria-hidden="true"
          className={cn(
            "[@media(hover:none)]:hidden! pointer-events-none absolute bottom-full z-20 mb-2 hidden gap-3.5 whitespace-nowrap rounded-[8px] bg-ink px-3 py-2 text-[12px] text-paper leading-tight group-hover/hint:flex",
            !isHoverOnly && "group-has-[:focus-visible]/hint:flex",
            align === "end" ? "right-0" : "left-0"
          )}
          data-testid="composer-hint"
        >
          {lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      )}
    </span>
  );
}
