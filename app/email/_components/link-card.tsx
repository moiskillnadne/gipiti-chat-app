import type { LucideIcon } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { cn } from "@/lib/utils";

const BUTTON_CLASS =
  "inline-flex min-h-12 w-full items-center justify-center rounded-[12px] border px-5 text-center font-medium text-base [overflow-wrap:anywhere] transition-colors duration-fast ease-canon aria-disabled:opacity-60";

/** The page's button or button-like link: black, or white with a border. */
export const getLinkButtonClass = (variant: "ink" | "white"): string =>
  cn(
    BUTTON_CLASS,
    variant === "ink"
      ? "border-ink bg-ink text-paper hover:bg-ink-2"
      : "border-rule-strong bg-card text-ink hover:border-ink"
  );

/** One state of a link's page: tile, title, text and what can be done. */
export function LinkCard({
  icon: Icon,
  title,
  text,
  isWarning = false,
  children,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  isWarning?: boolean;
  children?: ReactNode;
}): ReactElement {
  return (
    <div className="flex flex-col items-start">
      <span className="flex size-[52px] items-center justify-center rounded-[16px] border border-rule bg-card">
        <Icon
          aria-hidden
          className={cn("size-6", isWarning ? "text-warn-ink" : "text-ink")}
        />
      </span>
      <h1 className="mt-5 font-light text-[26px] text-ink leading-[1.2] tracking-[-0.02em] md:text-[30px]">
        {title}
      </h1>
      <p className="mt-3 text-base text-ink-2 leading-[1.5] [overflow-wrap:anywhere]">
        {text}
      </p>
      {Boolean(children) && (
        <div className="mt-6 flex w-full flex-col">{children}</div>
      )}
    </div>
  );
}
