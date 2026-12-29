"use client";

import { Tooltip as TooltipPrimitive } from "radix-ui";
import type { ReactElement } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const HOVER_DELAY_MS = 500;

type NameTooltipProps = {
  /** The full text of what may be cut short. */
  name: string | undefined;
  /** One element that takes a ref and the pointer handlers. */
  children: ReactElement;
};

/**
 * The hover hint for a name the user chose. Not a `title` attribute: Webvisor
 * sends those as they are, while the tooltip's text is part of the page.
 */
export function NameTooltip({ name, children }: NameTooltipProps) {
  if (!name) {
    return children;
  }

  return (
    <TooltipProvider delayDuration={HOVER_DELAY_MS}>
      <Tooltip>
        {/* Radix opens on focus too, which a `title` never did. */}
        <TooltipTrigger asChild onFocus={(event) => event.preventDefault()}>
          {children}
        </TooltipTrigger>
        <TooltipPrimitive.Portal>
          <TooltipContent className="max-w-[min(20rem,calc(100vw-2rem))] [overflow-wrap:anywhere]">
            {name}
          </TooltipContent>
        </TooltipPrimitive.Portal>
      </Tooltip>
    </TooltipProvider>
  );
}
