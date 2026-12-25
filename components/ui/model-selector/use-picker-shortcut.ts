"use client";

import { type MutableRefObject, useEffect } from "react";

import type { PickerView } from "@/lib/model-picker/picker-view";

/** true when the panel used the keys itself and the menu stays. */
export type PickerShortcut = () => boolean;

type UsePickerShortcutArgs = {
  shortcutRef: MutableRefObject<PickerShortcut | null>;
  view: PickerView;
  openAll: () => void;
};

/** Cmd/Ctrl+K on the first screen leads to the full list; elsewhere it closes. */
export function usePickerShortcut({
  shortcutRef,
  view,
  openAll,
}: UsePickerShortcutArgs): void {
  useEffect(() => {
    const takeShortcut: PickerShortcut = () => {
      if (view !== "home") {
        return false;
      }
      openAll();
      return true;
    };
    shortcutRef.current = takeShortcut;
    return () => {
      if (shortcutRef.current === takeShortcut) {
        shortcutRef.current = null;
      }
    };
  });
}
