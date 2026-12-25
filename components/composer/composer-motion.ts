"use client";

import { type Transition, useReducedMotion } from "framer-motion";

const OPEN = { type: "spring", duration: 0.3, bounce: 0 } as const;
const CLOSE = { type: "spring", duration: 0.25, bounce: 0 } as const;
const INSTANT = { duration: 0 } as const;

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
}: UseComposerMotionOptions): {
  form: ComposerMotion;
  child: ComposerMotion;
} => {
  const isReducedMotion = useReducedMotion();
  const spring = isExpanded ? OPEN : CLOSE;
  const shared = {
    layoutDependency: isPhone ? `${isExpanded}-${hasFiles}` : "desktop",
    transition: { layout: isAnimated && !isReducedMotion ? spring : INSTANT },
  };
  return {
    form: { layout: true, ...shared },
    child: { layout: "position", ...shared },
  };
};
