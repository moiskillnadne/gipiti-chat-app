"use client";

import { AnimatePresence, motion } from "framer-motion";
import type { ReactElement, ReactNode } from "react";

/** One state gives way to the next by opacity alone, in 200 ms. */
export function FadingState({
  stateKey,
  children,
}: {
  stateKey: string;
  children: ReactNode;
}): ReactElement {
  // The live region stays; what is animated is replaced inside it.
  return (
    <div aria-live="polite">
      <AnimatePresence initial={false} mode="wait">
        <motion.div
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          initial={{ opacity: 0 }}
          key={stateKey}
          transition={{ duration: 0.1 }}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
