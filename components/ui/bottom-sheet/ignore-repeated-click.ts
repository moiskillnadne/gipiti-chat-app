import type { MouseEvent } from "react";

/** A second click of a double click would land on the screen the first opened. */
export const ignoreRepeatedClick = (event: MouseEvent): void => {
  if (event.detail > 1 && !(event.target instanceof HTMLInputElement)) {
    event.preventDefault();
    event.stopPropagation();
  }
};
