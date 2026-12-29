import type { RefObject } from "react";

import { SECTION_TITLE_ID } from "../../_components/section-header";

/** The attribute a row's control carries, so that focus can find it again. */
export const CONTROL_ATTRIBUTE = "data-sign-in-control";

/**
 * Where focus goes after a dialog: the control of a row, looked up on close,
 * because the dialog's action may have replaced it. The section's title when
 * the row is gone.
 */
export const buildControlRef = (
  key: string
): RefObject<HTMLElement | null> => ({
  get current(): HTMLElement | null {
    return (
      document.querySelector<HTMLElement>(`[${CONTROL_ATTRIBUTE}="${key}"]`) ??
      document.getElementById(SECTION_TITLE_ID)
    );
  },
});
