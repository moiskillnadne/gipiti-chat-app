import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  HANDOVER_TTL_MS,
  readDraftChatId,
  releaseDraftChatId,
  stashProjectHandover,
  takeProjectHandover,
} from "@/lib/chat/project-handover";

const HANDOVER = {
  projectId: "p1",
  parts: [{ type: "text" as const, text: "вопрос" }],
};

const buildStorage = (): Storage => {
  const values = new Map<string, string>();

  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  } as Storage;
};

let storage = buildStorage();

beforeEach(() => {
  storage = buildStorage();
  vi.stubGlobal("window", { sessionStorage: storage });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("project hand-over", () => {
  it("is taken once", () => {
    stashProjectHandover("chat-once", HANDOVER, 1000);

    expect(takeProjectHandover("chat-once", 2000)).toEqual(HANDOVER);
    expect(takeProjectHandover("chat-once", 2000)).toBeNull();
  });

  it("survives a full page load through the storage", async () => {
    stashProjectHandover("chat-reload", HANDOVER, 1000);
    vi.resetModules();
    const fresh = await import("@/lib/chat/project-handover");

    expect(fresh.takeProjectHandover("chat-reload", 2000)).toEqual(HANDOVER);
    expect(fresh.takeProjectHandover("chat-reload", 2000)).toBeNull();
  });

  it("is not sent long after it was made", () => {
    stashProjectHandover("chat-late", HANDOVER, 1000);

    expect(takeProjectHandover("chat-late", 1001 + HANDOVER_TTL_MS)).toBeNull();
  });

  it("ignores a value that is not a hand-over", () => {
    storage.setItem("project-handover:chat-broken", '{"projectId":1}');

    expect(takeProjectHandover("chat-broken")).toBeNull();
  });

  it("keeps one draft chat id until the chat takes its message", () => {
    let counter = 0;
    const createId = (): string => {
      counter += 1;
      return `chat-draft-${counter}`;
    };
    const first = readDraftChatId("p1", createId);

    expect(readDraftChatId("p1", createId)).toBe(first);
    stashProjectHandover(first, HANDOVER);
    takeProjectHandover(first);
    expect(readDraftChatId("p1", createId)).not.toBe(first);
  });

  it("releases only the id it is told about", () => {
    const first = readDraftChatId("p2", () => "a");
    releaseDraftChatId("p2", "other");

    expect(readDraftChatId("p2", () => "b")).toBe(first);
  });

  it("works with a blocked storage", () => {
    vi.stubGlobal("window", {
      get sessionStorage(): Storage {
        throw new Error("blocked");
      },
    });
    stashProjectHandover("chat-blocked", HANDOVER);

    expect(takeProjectHandover("chat-blocked")).toEqual(HANDOVER);
  });
});
