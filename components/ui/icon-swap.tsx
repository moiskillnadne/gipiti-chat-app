"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";

const SPRING = { type: "spring", duration: 0.3, bounce: 0 } as const;
/** The same with reduced motion: the server renders it and cannot know. */
const SHOWN = { opacity: 1, scale: 1, filter: "blur(0px)" } as const;

type IconSwapProps = {
  /** Off for the icon that is there when the control first shows. */
  isAnimated: boolean;
  children: ReactNode;
};

/**
 * An icon that takes another's place: it grows out of a blur. Give it a `key`
 * per icon; the old one leaves at once.
 */
export function IconSwap({ isAnimated, children }: IconSwapProps) {
  // MotionConfig stops the scale under reduced motion, but not the blur.
  const isReducedMotion = useReducedMotion();
  const hidden = isReducedMotion
    ? { opacity: 0 }
    : { opacity: 0, scale: 0.25, filter: "blur(4px)" };

  return (
    <motion.span
      animate={SHOWN}
      className="relative inline-flex"
      initial={isAnimated ? hidden : false}
      transition={SPRING}
    >
      {children}
    </motion.span>
  );
}
