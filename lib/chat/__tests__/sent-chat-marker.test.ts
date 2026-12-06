import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearChatSentMarker,
  hasChatSentMarker,
  markChatSent,
} from "../sent-chat-marker";

const CHAT_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_CHAT_ID = "55555555-5555-4555-8555-555555555555";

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

describe("sent chat marker", () => {
  it("is absent until the chat is marked", () => {
    expect(hasChatSentMarker(CHAT_ID)).toBe(false);
  });

  it("marks one chat without touching another", () => {
    markChatSent(CHAT_ID);

    expect(hasChatSentMarker(CHAT_ID)).toBe(true);
    expect(hasChatSentMarker(OTHER_CHAT_ID)).toBe(false);
  });

  it("is gone once cleared", () => {
    markChatSent(CHAT_ID);

    clearChatSentMarker(CHAT_ID);

    expect(hasChatSentMarker(CHAT_ID)).toBe(false);
  });

  it("does not throw when storage is blocked", () => {
    vi.stubGlobal("window", {
      get sessionStorage(): Storage {
        throw new DOMException("blocked", "SecurityError");
      },
    });

    expect(() => markChatSent(CHAT_ID)).not.toThrow();
    expect(hasChatSentMarker(CHAT_ID)).toBe(false);
    expect(() => clearChatSentMarker(CHAT_ID)).not.toThrow();
  });
});
