"use client";

import type { LucideIcon } from "lucide-react";
import { type ReactElement, type ReactNode, useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

/** One state of a link's page: tile, title, text and what can be done. */
export function LinkCard({
  icon: Icon,
  title,
  text,
  isWarning = false,
  shouldFocusTitle = false,
  children,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  isWarning?: boolean;
  /** The person's own press led here: the focus follows to the new title. */
  shouldFocusTitle?: boolean;
  children?: ReactNode;
}): ReactElement {
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (shouldFocusTitle) {
      titleRef.current?.focus();
    }
  }, [shouldFocusTitle]);

  return (
    <div className="flex flex-col items-start">
      <span className="flex size-[52px] items-center justify-center rounded-[16px] border border-rule bg-card">
        <Icon
          aria-hidden
          className={cn("size-6", isWarning ? "text-warn-ink" : "text-ink")}
        />
      </span>
      <h1
        className="mt-5 font-light text-[26px] text-ink leading-[1.2] tracking-[-0.02em] outline-none md:text-[30px]"
        ref={titleRef}
        tabIndex={-1}
      >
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
