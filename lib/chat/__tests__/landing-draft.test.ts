import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  decideDraftModelId,
  dropLandingDraft,
  LANDING_DRAFT_MAX_LENGTH,
  LANDING_DRAFT_TTL_MS,
  peekLandingDraft,
  saveLandingDraft,
} from "../landing-draft";

const SAVED_AT = 1_000_000;
const DRAFT = { text: "Составь план переезда", modelId: "gpt-6.2-sol" };
const STORED = { ...DRAFT, savedAt: SAVED_AT };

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
  it("keeps the text and model until it is dropped", () => {
    saveLandingDraft(DRAFT, SAVED_AT);

    expect(peekLandingDraft(SAVED_AT)).toEqual(STORED);
    expect(peekLandingDraft(SAVED_AT)).toEqual(STORED);

    dropLandingDraft();

    expect(peekLandingDraft(SAVED_AT)).toBeNull();
  });

  it("keeps a draft without a model", () => {
    saveLandingDraft({ ...DRAFT, modelId: null }, SAVED_AT);

    expect(peekLandingDraft(SAVED_AT)?.modelId).toBeNull();
  });

  it("keeps a draft until it expires and drops it after", () => {
    saveLandingDraft(DRAFT, SAVED_AT);

    expect(peekLandingDraft(SAVED_AT + LANDING_DRAFT_TTL_MS)).toEqual(STORED);
    expect(peekLandingDraft(SAVED_AT + LANDING_DRAFT_TTL_MS + 1)).toBeNull();
    expect(peekLandingDraft(SAVED_AT)).toBeNull();
  });

  it("cuts a long text at the cap", () => {
    saveLandingDraft(
      { ...DRAFT, text: "а".repeat(LANDING_DRAFT_MAX_LENGTH + 10) },
      SAVED_AT
    );

    expect(peekLandingDraft(SAVED_AT)?.text).toHaveLength(
      LANDING_DRAFT_MAX_LENGTH
    );
  });

  it("removes an older draft when the text is blank", () => {
    saveLandingDraft(DRAFT, SAVED_AT);
    saveLandingDraft({ ...DRAFT, text: "  " }, SAVED_AT);

    expect(peekLandingDraft(SAVED_AT)).toBeNull();
  });

  it("returns nothing for a foreign value under its key", () => {
    window.sessionStorage.setItem("landing-draft", '{"text":1}');

    expect(peekLandingDraft(SAVED_AT)).toBeNull();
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
    expect(() => dropLandingDraft()).not.toThrow();
    expect(peekLandingDraft(SAVED_AT)).toBeNull();
  });
});

describe("the model a landing draft carries", () => {
  const example = "Деревянный домик на берегу горного озера, туман над водой";
  const decide = (text: string, isChosen = false): string | null =>
    decideDraftModelId({
      text,
      exampleText: example,
      modelId: "nano-banana-3",
      isChosen,
    });

  it("is the task's for its untouched example", () => {
    expect(decide(example)).toBe("nano-banana-3");
  });

  it("is the task's while half of the example's words remain", () => {
    expect(decide("Деревянный домик на берегу лесного пруда, туман")).toBe(
      "nano-banana-3"
    );
  });

  it("is none for the visitor's own question under the opening tab", () => {
    expect(decide("Как составить резюме на должность бухгалтера?")).toBeNull();
    expect(decide("Что приготовить на ужин из курицы и риса?")).toBeNull();
    expect(decide("")).toBeNull();
  });

  it("is the task's for any text when the visitor chose the task", () => {
    expect(decide("Как составить резюме?", true)).toBe("nano-banana-3");
  });
});
