"use client";

import { motion } from "framer-motion";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function ThoughtDot({ isActive = false }: { isActive?: boolean }) {
  return (
    <span
      className={cn(
        "size-1.5 rounded-full bg-ink-4",
        isActive && "bg-ink motion-safe:animate-pulse"
      )}
    />
  );
}

/** A mark and its step; the thread goes down to the next mark. */
export function ChainRow({
  mark,
  children,
}: {
  mark: ReactNode;
  children: ReactNode;
}) {
  return (
    <motion.li
      animate={{ opacity: 1 }}
      className="relative flex gap-3 pb-3 last:pb-0"
      data-testid="answer-step"
      initial={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
    >
      <span
        aria-hidden="true"
        className="absolute top-5 bottom-0 left-[9.5px] w-px bg-rule [li:last-child>&]:hidden"
      />
      <span
        aria-hidden="true"
        className="flex size-5 flex-none items-center justify-center"
      >
        {mark}
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </motion.li>
  );
}
