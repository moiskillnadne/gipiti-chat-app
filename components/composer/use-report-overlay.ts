"use client";

import { useEffect, useLayoutEffect } from "react";

type UseReportOverlayOptions = {
  isOpen: boolean;
  /** A sheet reports its closing itself, once the focus is back. */
  isSheet: boolean;
  onChange?: (isOpen: boolean) => void;
};

/** Tells the composer that one of its menus is open. */
export const useReportOverlay = ({
  isOpen,
  isSheet,
  onChange,
}: UseReportOverlayOptions): void => {
  // Before the sheet's focus trap (a passive effect) takes the focus away.
  useLayoutEffect(() => {
    if (isOpen) {
      onChange?.(true);
    } else if (!isSheet) {
      onChange?.(false);
    }
  }, [isOpen, isSheet, onChange]);

  // The menu goes away with its button.
  useEffect(() => () => onChange?.(false), [onChange]);
};
