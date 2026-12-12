type MarkerStorage = Pick<Storage, "getItem" | "setItem">;

/** `tab` is `sessionStorage`, `browser` is `localStorage` (shared by all tabs). */
export type TrackOnceScope = "tab" | "browser";

const KEY_PREFIX = "gipiti:analytics-once:";

const getScopedStorage = (scope: TrackOnceScope): MarkerStorage | null => {
  try {
    if (typeof window === "undefined") {
      return null;
    }
    return scope === "browser" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
};

type TrackOnceOptions = {
  scope?: TrackOnceScope;
  /** Injectable for tests; defaults to the storage of `scope`. */
  storage?: MarkerStorage | null;
};

/**
 * Runs `fire` unless `key` was already run in this scope (the tab session by
 * default, the whole browser with `scope: "browser"`). A storage that is
 * missing or throws means "fire anyway": losing a duplicate guard is better
 * than losing the event. Never throws because of the storage.
 */
export const trackOnce = (
  key: string,
  fire: () => void,
  { scope = "tab", storage }: TrackOnceOptions = {}
): void => {
  const markerStorage =
    storage === undefined ? getScopedStorage(scope) : storage;
  const markerKey = `${KEY_PREFIX}${key}`;

  try {
    if (markerStorage?.getItem(markerKey)) {
      return;
    }
    markerStorage?.setItem(markerKey, "1");
  } catch {
    // Storage is unavailable (private mode, quota): fire without a guard.
  }

  fire();
};
