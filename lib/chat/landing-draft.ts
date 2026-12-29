/**
 * What a visitor typed on the home page before signing up, kept in
 * sessionStorage until the first message of a chat is sent.
 *
 * Plain functions, like `input-draft.ts`: a blocked or full storage loses the
 * text and nothing else. The text never goes into a URL.
 * A duplicated tab gets its own copy of the draft, which is accepted.
 */

export type LandingDraft = {
  text: string;
  /** The model for the chat that takes the text; null leaves its usual one. */
  modelId: string | null;
};

export type StoredLandingDraft = LandingDraft & { savedAt: number };

const STORAGE_KEY = "landing-draft";

export const LANDING_DRAFT_MAX_LENGTH = 2000;

export const LANDING_DRAFT_TTL_MS = 2 * 60 * 60 * 1000;

const isStoredDraft = (value: unknown): value is StoredLandingDraft =>
  typeof value === "object" &&
  value !== null &&
  "text" in value &&
  typeof value.text === "string" &&
  "modelId" in value &&
  (value.modelId === null || typeof value.modelId === "string") &&
  "savedAt" in value &&
  typeof value.savedAt === "number";

export const dropLandingDraft = (): void => {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: there is nothing to remove.
  }
};

/** Saves the draft as of `savedAt`; a blank text removes an older one. */
export const saveLandingDraft = (
  draft: LandingDraft,
  savedAt: number = Date.now()
): void => {
  if (typeof window === "undefined") {
    return;
  }
  if (!draft.text.trim()) {
    dropLandingDraft();
    return;
  }
  try {
    const stored: StoredLandingDraft = {
      text: draft.text.slice(0, LANDING_DRAFT_MAX_LENGTH),
      modelId: draft.modelId,
      savedAt,
    };
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Quota exceeded or storage blocked: sign-up must go on without the text.
  }
};

/** The kept draft; null when none, expired (then removed) or unreadable. */
export const peekLandingDraft = (
  now: number = Date.now()
): StoredLandingDraft | null => {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const storedValue = window.sessionStorage.getItem(STORAGE_KEY);
    if (!storedValue) {
      return null;
    }
    const stored: unknown = JSON.parse(storedValue);
    if (!isStoredDraft(stored) || now - stored.savedAt > LANDING_DRAFT_TTL_MS) {
      dropLandingDraft();
      return null;
    }
    return stored;
  } catch {
    return null;
  }
};

const toWords = (text: string): string[] =>
  text
    .toLowerCase()
    .replaceAll("ё", "е")
    .match(/[\p{L}\p{N}]+/gu) ?? [];

/** At least half of the example's words are still in `text`. */
const isLightEdit = (text: string, exampleText: string): boolean => {
  const exampleWords = toWords(exampleText);
  const words = new Set(toWords(text));
  const keptCount = exampleWords.filter((word) => words.has(word)).length;

  return keptCount > 0 && keptCount * 2 >= exampleWords.length;
};

type DraftModelChoice = {
  text: string;
  /** The example that goes with `modelId`. */
  exampleText: string;
  modelId: string;
  /** The visitor picked the tab or «Сделать так же» themself. */
  isChosen: boolean;
};

/**
 * The model a draft carries. A task's model applies when the visitor chose the
 * task, or the text is still its example or a light edit of it. A question of
 * the visitor's own, typed under the tab the page opened on, carries none: it
 * must not land in an image model.
 */
export const decideDraftModelId = ({
  text,
  exampleText,
  modelId,
  isChosen,
}: DraftModelChoice): string | null =>
  isChosen || isLightEdit(text, exampleText) ? modelId : null;
