import { EMPTY_PAYWALL_MEMORY, type PaywallMemory } from "./paywall-rules";

const KEY_PREFIX = "gipiti:paywall:";

type MemoryStorage = Pick<Storage, "getItem" | "setItem">;

export type PaywallMemoryStore = {
  /** Read fresh: another tab may have shown a window meanwhile. */
  read: (userId: string) => PaywallMemory;
  write: (userId: string, memory: PaywallMemory) => void;
};

const isOptionalNumber = (value: unknown): value is number | null =>
  value === null || typeof value === "number";

const parseMemory = (raw: string): PaywallMemory | null => {
  try {
    const value: Partial<PaywallMemory> | null = JSON.parse(raw);
    if (
      typeof value?.epoch !== "string" ||
      !Array.isArray(value.shownThresholds) ||
      !isOptionalNumber(value.lastShownAt) ||
      !isOptionalNumber(value.lastShownVisit) ||
      typeof value.showCount !== "number" ||
      typeof value.visitStartedAt !== "number" ||
      typeof value.lastActivityAt !== "number"
    ) {
      return null;
    }

    return value as PaywallMemory;
  } catch {
    return null;
  }
};

/**
 * The memory of the windows, in `localStorage` per account. A storage that is
 * blocked, full or holds something unreadable falls back to the memory of the
 * tab, so the window is not shown again and again.
 */
export const createPaywallMemoryStore = (
  getStorage: () => MemoryStorage = () => window.localStorage
): PaywallMemoryStore => {
  const tabMemory = new Map<string, PaywallMemory>();
  /** Set by a failed write: what the storage holds is then out of date. */
  let isStorageBroken = false;

  return {
    read: (userId) => {
      const fallback = tabMemory.get(userId) ?? EMPTY_PAYWALL_MEMORY;
      if (isStorageBroken) {
        return fallback;
      }
      try {
        const raw = getStorage().getItem(`${KEY_PREFIX}${userId}`);

        return (raw && parseMemory(raw)) || fallback;
      } catch {
        return fallback;
      }
    },
    write: (userId, memory) => {
      tabMemory.set(userId, memory);
      try {
        getStorage().setItem(`${KEY_PREFIX}${userId}`, JSON.stringify(memory));
        isStorageBroken = false;
      } catch {
        // The tab's memory stands in: a notice is not worth an error.
        isStorageBroken = true;
      }
    },
  };
};
