/** No pointer that hovers: a phone or a tablet, with an on-screen keyboard. */
export const isTouchOnly = (): boolean =>
  window.matchMedia("(hover: none)").matches;
