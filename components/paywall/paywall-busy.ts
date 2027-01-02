/** A key this recent means the user is typing. */
export const TYPING_PAUSE_MS = 3000;
/** A window that only a recent key holds off waits this long at most. */
export const MAX_TYPING_WAIT_MS = 10 * 1000;

/** Anything open over the chat: a dialog, a sheet or a menu. */
const OVERLAY_SELECTOR =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';

/** "typing": nothing but a recent key, which passes by itself. */
export type BusyReason = "source" | "overlay" | "typing";

export const hasOpenOverlay = (): boolean =>
  document.querySelector(OVERLAY_SELECTOR) !== null;

/** What the user is in the middle of right now, or null. */
export const getBusyReason = ({
  busySources,
  hasOverlay,
  lastKeyAt,
  now,
}: {
  /** Who said the user is in the middle of something. */
  busySources: ReadonlySet<string>;
  hasOverlay: boolean;
  lastKeyAt: number;
  now: number;
}): BusyReason | null => {
  if (busySources.size > 0) {
    return "source";
  }
  if (hasOverlay) {
    return "overlay";
  }

  return now - lastKeyAt < TYPING_PAUSE_MS ? "typing" : null;
};

/**
 * How long a due window waits before asking again, or null to give up: only
 * typing is waited out, and for no longer than the limit in all.
 */
export const getTypingWaitMs = ({
  reason,
  lastKeyAt,
  now,
  waitStartedAt,
}: {
  reason: BusyReason;
  lastKeyAt: number;
  now: number;
  /** When the window was first found to be due and held off. */
  waitStartedAt: number;
}): number | null => {
  if (reason !== "typing") {
    return null;
  }
  const waitMs = lastKeyAt + TYPING_PAUSE_MS - now;

  return now + waitMs - waitStartedAt <= MAX_TYPING_WAIT_MS ? waitMs : null;
};
