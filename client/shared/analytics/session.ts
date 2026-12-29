const STORAGE_KEY = "gipiti:analytics-session";

export const SESSION_IDLE_MS = 30 * 60 * 1000;

export type AnalyticsSession = {
  sessionId: string;
  entryPath: string;
  referrerHost: string | null;
};

type StoredSession = AnalyticsSession & { lastActiveAt: number };

type SessionReaderDeps = {
  getStorage: () => Pick<Storage, "getItem" | "setItem">;
  now: () => number;
  createId: () => string;
  readReferrer: () => string;
  readHost: () => string;
  /** `PerformanceNavigationTiming.type` of the current page load. */
  readNavigationType: () => string | null;
};

// The referrer of such a load was already counted, or is not where it came from.
const REPEATED_NAVIGATIONS = new Set(["reload", "back_forward"]);

/** The host of an outside referrer; null for our own pages and for none. */
export const toExternalHost = (
  referrer: string,
  ownHost: string
): string | null => {
  try {
    const { host } = new URL(referrer);

    return host && host !== ownHost ? host : null;
  } catch {
    return null;
  }
};

const isStoredSession = (value: unknown): value is StoredSession =>
  typeof value === "object" &&
  value !== null &&
  "sessionId" in value &&
  typeof value.sessionId === "string" &&
  "entryPath" in value &&
  typeof value.entryPath === "string" &&
  "lastActiveAt" in value &&
  typeof value.lastActiveAt === "number";

/**
 * A visit: an id kept in `sessionStorage` (per tab), renewed after 30 idle
 * minutes. Without a usable storage it lives in memory.
 */
export const createSessionReader = ({
  getStorage,
  now,
  createId,
  readReferrer,
  readHost,
  readNavigationType,
}: SessionReaderDeps) => {
  let memory: StoredSession | null = null;
  // One reader lives as long as the loaded page.
  let isFirstRead = true;

  /** `document.referrer` describes the page load, not a later renewal. */
  const readEntryReferrer = (): string | null =>
    isFirstRead && !REPEATED_NAVIGATIONS.has(readNavigationType() ?? "")
      ? toExternalHost(readReferrer(), readHost())
      : null;

  const load = (): StoredSession | null => {
    try {
      const raw = getStorage().getItem(STORAGE_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;

      return isStoredSession(parsed) ? parsed : memory;
    } catch {
      return memory;
    }
  };

  const save = (session: StoredSession): void => {
    memory = session;
    try {
      getStorage().setItem(STORAGE_KEY, JSON.stringify(session));
    } catch {
      // Private mode or a full quota: the in-memory copy serves this page.
    }
  };

  return (
    path: string,
    { isLookBack = false }: { isLookBack?: boolean } = {}
  ): AnalyticsSession => {
    const stored = load();
    const time = now();
    const isCurrent =
      stored !== null &&
      (isLookBack || time - stored.lastActiveAt < SESSION_IDLE_MS);
    const session: StoredSession = isCurrent
      ? stored
      : {
          sessionId: createId(),
          entryPath: path,
          referrerHost: readEntryReferrer(),
          lastActiveAt: time,
        };

    isFirstRead = false;

    if (!(isLookBack && isCurrent)) {
      save({ ...session, lastActiveAt: time });
    }
    const { sessionId, entryPath, referrerHost } = session;

    return { sessionId, entryPath, referrerHost };
  };
};
