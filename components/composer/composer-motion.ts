"use client";

import { type Transition, useReducedMotion } from "framer-motion";
import { useEffect, useState } from "react";

const OPEN = { type: "spring", duration: 0.3, bounce: 0 } as const;
const CLOSE = { type: "spring", duration: 0.25, bounce: 0 } as const;
const INSTANT = { duration: 0 } as const;
/** Covers the renders a swap of the rows causes: the focus moves, then settles. */
const SWAP_MS = 100;

/** The layout props of a part of the composer. */
export type ComposerMotion = {
  layout: true | "position";
  /** The parts are measured only when this changes, never on typing. */
  layoutDependency: string;
  transition: { layout: Transition };
};

type UseComposerMotionOptions = {
  isPhone: boolean;
  isAnimated: boolean;
  isExpanded: boolean;
  hasFiles: boolean;
  /** A line under the tiles: the form grows with it. */
  hasFilesNotice: boolean;
  /** The dictation row and the toolbar take each other's place with it. */
  isDictating: boolean;
};

/**
 * How the phone composer grows and shrinks. From `md` the dependency never
 * changes, so nothing is measured or moved.
 */
export const useComposerMotion = ({
  isPhone,
  isAnimated,
  isExpanded,
  hasFiles,
  hasFilesNotice,
  isDictating,
}: UseComposerMotionOptions): {
  form: ComposerMotion;
  child: ComposerMotion;
} => {
  const isReducedMotion = useReducedMotion();
  const [settledDictating, setSettledDictating] = useState(isDictating);
  const isSwapping = settledDictating !== isDictating;

  useEffect(() => {
    const timer = window.setTimeout(
      () => setSettledDictating(isDictating),
      SWAP_MS
    );
    return () => window.clearTimeout(timer);
  }, [isDictating]);

  const spring = isExpanded ? OPEN : CLOSE;
  const shared = {
    layoutDependency: isPhone
      ? `${isExpanded}-${hasFiles}-${hasFilesNotice}`
      : "desktop",
    // A part mounted while the form moves has no snapshot and would be drawn
    // out of place. Held for a while: Motion starts a frame later and reads the
    // latest transition.
    transition: {
      layout: isAnimated && !(isReducedMotion || isSwapping) ? spring : INSTANT,
    },
  };
  return {
    form: { layout: true, ...shared },
    child: { layout: "position", ...shared },
  };
};
