"use client";

import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
} from "framer-motion";
import { type ReactNode, useLayoutEffect, useRef } from "react";

const HEIGHT_TRANSITION = { type: "spring", duration: 0.3, bounce: 0 } as const;

type AnimatedHeightProps = {
  /** Off while the content changes under the user's hands (typing). */
  isAnimated?: boolean;
  /** Classes of the measured wrapper: its size is what the outer box takes. */
  className?: string;
  children: ReactNode;
};

/** A box that follows the height of its content with a spring. */
export function AnimatedHeight({
  isAnimated = true,
  className,
  children,
}: AnimatedHeightProps) {
  const innerRef = useRef<HTMLDivElement>(null);
  const height = useMotionValue<number | string>("auto");
  // The app's MotionConfig does not reach an imperative `animate`.
  const isReducedMotion = useReducedMotion();
  // Read by the observer, which outlives the render it was made in.
  const isAnimatedRef = useRef(true);
  isAnimatedRef.current = isAnimated && !isReducedMotion;

  useLayoutEffect(() => {
    const inner = innerRef.current;
    if (!inner) {
      return;
    }
    // `offsetHeight` ignores transforms, such as a popover's opening zoom.
    // The first height is the one already shown: nothing to animate.
    height.set(inner.offsetHeight);
    const observer = new ResizeObserver(() => {
      const nextHeight = inner.offsetHeight;
      if (isAnimatedRef.current) {
        animate(height, nextHeight, HEIGHT_TRANSITION);
      } else {
        height.stop();
        height.set(nextHeight);
      }
    });
    observer.observe(inner);
    return () => {
      observer.disconnect();
      height.stop();
    };
  }, [height]);

  return (
    <motion.div className="overflow-hidden" style={{ height }}>
      <div className={className} ref={innerRef}>
        {children}
      </div>
    </motion.div>
  );
}
