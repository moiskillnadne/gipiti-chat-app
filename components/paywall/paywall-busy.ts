/** A key this recent means the user is typing. */
export const TYPING_PAUSE_MS = 3000;

/** Anything open over the chat: a dialog, a sheet or a menu. */
const OVERLAY_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

export const isUserBusy = ({
  busySources,
  lastKeyAt,
  now,
}: {
  /** Who said the user is in the middle of something. */
  busySources: ReadonlySet<string>;
  lastKeyAt: number;
  now: number;
}): boolean =>
  busySources.size > 0 ||
  now - lastKeyAt < TYPING_PAUSE_MS ||
  document.querySelector(OVERLAY_SELECTOR) !== null;
