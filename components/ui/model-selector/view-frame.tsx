"use client";

import { motion, PresenceContext, useIsPresent } from "framer-motion";
import { forwardRef, type ReactNode } from "react";

import type { PickerView } from "@/lib/model-picker/picker-view";
import { cn } from "@/lib/utils";

const EASE_CANON = [0.22, 1, 0.36, 1] as const;
export const VIEW_ENTER_SECONDS = 0.25;

const VIEW_VARIANTS = {
  enter: (direction: number) => ({ opacity: 0, x: direction * 24 }),
  center: {
    opacity: 1,
    x: 0,
    transition: { duration: VIEW_ENTER_SECONDS, ease: EASE_CANON },
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: -direction * 12,
    transition: { duration: 0.15, ease: "easeOut" },
  }),
} as const;

type ViewFrameProps = {
  view: PickerView;
  direction: 1 | -1;
  className?: string;
  children: ReactNode;
};

/** One screen of the menu as it slides in and out. */
export const ViewFrame = forwardRef<HTMLDivElement, ViewFrameProps>(
  function ViewFrame({ view, direction, className, children }, ref) {
    const isPresent = useIsPresent();

    return (
      <motion.div
        animate="center"
        className={cn("flex min-h-0 flex-col", className)}
        custom={direction}
        data-picker-view={view}
        exit="exit"
        initial="enter"
        // The leaving screen takes no clicks, focus or screen reader.
        inert={!isPresent}
        ref={ref}
        variants={VIEW_VARIANTS}
      >
        {/* The screen's own moving parts (the tab pill, sorting rows) must not
            take part in its exit: framer-motion waits for one that is still
            moving and then never removes the screen. */}
        <PresenceContext.Provider value={null}>
          {children}
        </PresenceContext.Provider>
      </motion.div>
    );
  }
);
