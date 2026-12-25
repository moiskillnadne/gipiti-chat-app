"use client";

import { AnimatePresence, motion, useIsPresent } from "framer-motion";
import { forwardRef, type ReactNode } from "react";

import { cn } from "@/lib/utils";

type LabelProps = {
  isTruncated: boolean;
  className?: string;
  children: ReactNode;
};

const Label = forwardRef<HTMLSpanElement, LabelProps>(function Label(
  { isTruncated, className, children },
  ref
) {
  const isPresent = useIsPresent();

  return (
    <motion.span
      animate={{ opacity: 1, y: 0, transition: { duration: 0.2 } }}
      aria-hidden={isPresent ? undefined : true}
      className={cn(
        "[grid-area:1/1]",
        // Only the label that stays is `.truncate`: tests read the name by it.
        isTruncated &&
          (isPresent
            ? "truncate"
            : "overflow-hidden text-ellipsis whitespace-nowrap"),
        className
      )}
      exit={{ opacity: 0, y: -4, transition: { duration: 0.15 } }}
      initial={{ opacity: 0, y: 4 }}
      ref={ref}
    >
      {children}
    </motion.span>
  );
});

type SwapLabelProps = {
  /** A new value swaps the label: the old one leaves as the new one rises. */
  swapKey: string;
  isTruncated?: boolean;
  className?: string;
  labelClassName?: string;
  children: ReactNode;
};

/**
 * Both labels share one grid cell while they overlap, so nothing around them
 * moves until the old one is gone.
 */
export function SwapLabel({
  swapKey,
  isTruncated = false,
  className,
  labelClassName,
  children,
}: SwapLabelProps) {
  return (
    <span className={cn("grid grid-cols-[minmax(0,1fr)]", className)}>
      <AnimatePresence initial={false}>
        <Label
          className={labelClassName}
          isTruncated={isTruncated}
          key={swapKey}
        >
          {children}
        </Label>
      </AnimatePresence>
    </span>
  );
}
