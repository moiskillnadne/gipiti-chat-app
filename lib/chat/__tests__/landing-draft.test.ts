import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LANDING_DRAFT_MAX_LENGTH,
  LANDING_DRAFT_TTL_MS,
  saveLandingDraft,
  takeLandingDraft,
} from "../landing-draft";

const SAVED_AT = 1_000_000;
const DRAFT = { text: "Составь план переезда", modelId: "gpt-6.2-sol" };

/** Minimal in-memory `Storage` for the node test environment. */
const createMemoryStorage = (): Storage => {
  const entries = new Map<string, string>();
  return {
    get length() {
      return entries.size;
    },
    clear: () => entries.clear(),
    getItem: (key) => entries.get(key) ?? null,
    key: (index) => [...entries.keys()][index] ?? null,
    removeItem: (key) => {
      entries.delete(key);
    },
    setItem: (key, value) => {
      entries.set(key, value);
    },
  };
};

beforeEach(() => {
  vi.stubGlobal("window", { sessionStorage: createMemoryStorage() });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("landing draft", () => {
  it("gives the saved text and model back once", () => {
    saveLandingDraft(DRAFT, SAVED_AT);

    expect(takeLandingDraft(SAVED_AT)).toEqual(DRAFT);
    expect(takeLandingDraft(SAVED_AT)).toBeNull();
  });

  it("keeps a draft until it expires and drops it after", () => {
    saveLandingDraft(DRAFT, SAVED_AT);
    expect(takeLandingDraft(SAVED_AT + LANDING_DRAFT_TTL_MS)).toEqual(DRAFT);

    saveLandingDraft(DRAFT, SAVED_AT);
    expect(takeLandingDraft(SAVED_AT + LANDING_DRAFT_TTL_MS + 1)).toBeNull();
  });

  it("cuts a long text at the cap", () => {
    saveLandingDraft(
      { ...DRAFT, text: "а".repeat(LANDING_DRAFT_MAX_LENGTH + 10) },
      SAVED_AT
    );

    expect(takeLandingDraft(SAVED_AT)?.text).toHaveLength(
      LANDING_DRAFT_MAX_LENGTH
    );
  });

  it("removes an older draft when the text is blank", () => {
    saveLandingDraft(DRAFT, SAVED_AT);
    saveLandingDraft({ ...DRAFT, text: "  " }, SAVED_AT);

    expect(takeLandingDraft(SAVED_AT)).toBeNull();
  });

  it("returns nothing for a foreign value under its key", () => {
    window.sessionStorage.setItem("landing-draft", '{"text":1}');

    expect(takeLandingDraft(SAVED_AT)).toBeNull();
  });

  it("does not throw when storage is blocked", () => {
    const refuse = (): never => {
      throw new Error("blocked");
    };
    vi.stubGlobal("window", {
      sessionStorage: {
        getItem: refuse,
        setItem: refuse,
        removeItem: refuse,
      },
    });

    expect(() => saveLandingDraft(DRAFT, SAVED_AT)).not.toThrow();
    expect(takeLandingDraft(SAVED_AT)).toBeNull();
  });
});
