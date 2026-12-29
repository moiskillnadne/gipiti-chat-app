/**
 * What a visitor typed on the home page before signing up, kept in
 * sessionStorage until the chat takes it into the composer.
 *
 * Plain functions, like `input-draft.ts`: a blocked or full storage loses the
 * text and nothing else. The text never goes into a URL.
 */

export type LandingDraft = {
  text: string;
  /** The model of the task the visitor chose. */
  modelId: string;
};

type StoredLandingDraft = LandingDraft & { savedAt: number };

const STORAGE_KEY = "landing-draft";

export const LANDING_DRAFT_MAX_LENGTH = 2000;

export const LANDING_DRAFT_TTL_MS = 2 * 60 * 60 * 1000;

const isStoredDraft = (value: unknown): value is StoredLandingDraft =>
  typeof value === "object" &&
  value !== null &&
  "text" in value &&
  typeof value.text === "string" &&
  "modelId" in value &&
  typeof value.modelId === "string" &&
  "savedAt" in value &&
  typeof value.savedAt === "number";

/** Saves the draft; a blank text removes an older one. */
export const saveLandingDraft = (
  draft: LandingDraft,
  now: number = Date.now()
): void => {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (!draft.text.trim()) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return;
    }
    const stored: StoredLandingDraft = {
      text: draft.text.slice(0, LANDING_DRAFT_MAX_LENGTH),
      modelId: draft.modelId,
      savedAt: now,
    };
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Quota exceeded or storage blocked: sign-up must go on without the text.
  }
};

/** Returns the draft once and removes it; null when none, expired or unreadable. */
export const takeLandingDraft = (
  now: number = Date.now()
): LandingDraft | null => {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const storedValue = window.sessionStorage.getItem(STORAGE_KEY);
    if (!storedValue) {
      return null;
    }
    window.sessionStorage.removeItem(STORAGE_KEY);
    const stored: unknown = JSON.parse(storedValue);
    if (!isStoredDraft(stored) || now - stored.savedAt > LANDING_DRAFT_TTL_MS) {
      return null;
    }
    return { text: stored.text, modelId: stored.modelId };
  } catch {
    return null;
  }
};
