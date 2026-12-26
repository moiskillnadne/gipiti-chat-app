import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readInputDraft } from "@/lib/chat/input-draft";
import {
  dropProjectHandover,
  HANDOVER_TTL_MS,
  handOverToNewChat,
  readDraftChatId,
  releaseDraftChatId,
  stashProjectHandover,
  takeProjectHandover,
} from "@/lib/chat/project-handover";

const HANDOVER = {
  projectId: "p1",
  draftChatId: "draft-1",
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
  dropProjectHandover("p1");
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

  it("keeps one draft id until the chat takes its message", () => {
    let counter = 0;
    const createId = (): string => {
      counter += 1;
      return `draft-new-${counter}`;
    };
    const first = readDraftChatId("p1", createId);

    expect(readDraftChatId("p1", createId)).toBe(first);
    stashProjectHandover("chat-draft", { ...HANDOVER, draftChatId: first });
    takeProjectHandover("chat-draft");
    expect(readDraftChatId("p1", createId)).not.toBe(first);
  });

  it("releases the draft id even when it is too late to send", () => {
    readDraftChatId("p1", () => "old-draft");
    stashProjectHandover(
      "chat-expired",
      { ...HANDOVER, draftChatId: "old-draft" },
      1000
    );
    takeProjectHandover("chat-expired", 1001 + HANDOVER_TTL_MS);

    expect(readDraftChatId("p1", () => "new-draft")).toBe("new-draft");
  });

  it("gives each send of one draft its own chat, as duplicated tabs do", () => {
    let counter = 0;
    const createId = (): string => {
      counter += 1;
      return `tab-chat-${counter}`;
    };
    const draftChatId = readDraftChatId("p1", () => "shared-draft");
    const send = (): string =>
      handOverToNewChat({ ...HANDOVER, draftChatId, text: "вопрос" }, createId);
    const first = send();
    const second = send();

    expect(second).not.toBe(first);
    expect([first, second]).not.toContain(draftChatId);
    expect(readInputDraft(second)).toBe("вопрос");
  });

  it("drops a hand-over that was never taken, with its draft", () => {
    const chatId = handOverToNewChat(
      { ...HANDOVER, text: "старый текст" },
      () => "chat-dropped"
    );
    dropProjectHandover("p1");

    expect(takeProjectHandover(chatId)).toBeNull();
    expect(readInputDraft(chatId)).toBe("");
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
