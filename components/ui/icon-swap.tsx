"use client";

import { motion, useReducedMotion } from "framer-motion";
import { type ReactNode, useEffect, useRef } from "react";

const SPRING = { type: "spring", duration: 0.3, bounce: 0 } as const;

/**
 * false during the first render, true after it: a control that swaps its icon
 * passes it on, so nothing moves when the page first shows.
 */
export function useHasMounted(): boolean {
  const hasMountedRef = useRef(false);
  useEffect(() => {
    hasMountedRef.current = true;
  }, []);
  return hasMountedRef.current;
}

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
  const shown = isReducedMotion
    ? { opacity: 1 }
    : { opacity: 1, scale: 1, filter: "blur(0px)" };

  return (
    <motion.span
      animate={shown}
      className="relative inline-flex"
      initial={isAnimated ? hidden : false}
      transition={SPRING}
    >
      {children}
    </motion.span>
  );
}
