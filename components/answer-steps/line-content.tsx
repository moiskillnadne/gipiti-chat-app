"use client";

import { ChevronRight, TriangleAlert } from "lucide-react";
import { useState } from "react";

import { SwapLabel } from "@/components/ui/swap-label";
import { useAreExternalImagesBlocked } from "@/contexts/external-images-context";
import { cn } from "@/lib/utils";

import type { LineView } from "./get-line-state";
import { SiteIcon } from "./site-icon";

const MAX_LINE_ICONS = 3;
/** One pass of `animate-steps-light` in `app/globals.css`. */
const LIGHT_PASS_MS = 2200;

const getLightDelay = (): string => `-${Date.now() % LIGHT_PASS_MS}ms`;

type LineContentProps = {
  view: LineView;
  text: string;
  /** Off while the window is open: the light is on its current step. */
  isLit: boolean;
  hasArrow: boolean;
};

/** The words of the line, its warning mark, site icons and arrow. */
export function LineContent({ view, text, isLit, hasArrow }: LineContentProps) {
  const areExternalImagesBlocked = useAreExternalImagesBlocked();
  // A line that replaces another goes on with its sweep.
  const [lightDelay] = useState(getLightDelay);
  const icons = areExternalImagesBlocked
    ? []
    : view.sites.slice(0, MAX_LINE_ICONS);

  return (
    <>
      {view.isWarning && (
        <TriangleAlert aria-hidden="true" className="size-4 flex-none" />
      )}
      <SwapLabel className="min-w-0" isTruncated swapKey={view.key}>
        <span
          className={cn(isLit && "animate-steps-light")}
          style={isLit ? { animationDelay: lightDelay } : undefined}
        >
          {text}
        </span>
      </SwapLabel>
      {icons.length > 0 && (
        <span className="flex flex-none items-center gap-1">
          {icons.map((site) => (
            <SiteIcon key={site.domain} site={site} />
          ))}
        </span>
      )}
      {hasArrow && (
        <ChevronRight aria-hidden="true" className="size-3.5 flex-none" />
      )}
    </>
  );
}
