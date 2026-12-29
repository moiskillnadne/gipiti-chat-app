import { describe, expect, it } from "vitest";
import {
  createSessionReader,
  SESSION_IDLE_MS,
  toExternalHost,
} from "@/client/shared/analytics/session";

const createStorage = () => {
  const entries = new Map<string, string>();

  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      entries.set(key, value);
    },
  };
};

const setup = (getStorage = createStorage, navigationType = "navigate") => {
  const storage = getStorage();
  const clock = { time: 0 };
  let counter = 0;
  const read = createSessionReader({
    getStorage: () => storage,
    now: () => clock.time,
    createId: () => `session-${++counter}`,
    readReferrer: () => "https://ya.ru/search?text=gipiti",
    readHost: () => "gipiti.ru",
    readNavigationType: () => navigationType,
  });

  return { read, clock };
};

describe("the analytics session", () => {
  it("keeps the id, entry path and referrer host while in use", () => {
    const { read, clock } = setup();
    read("/");
    clock.time = SESSION_IDLE_MS - 1;
    read("/models");
    clock.time += SESSION_IDLE_MS - 1;

    expect(read("/blog")).toEqual({
      sessionId: "session-1",
      entryPath: "/",
      referrerHost: "ya.ru",
    });
  });

  it("starts a new session after 30 idle minutes, with no referrer", () => {
    const { read, clock } = setup();
    read("/");
    clock.time = SESSION_IDLE_MS;

    expect(read("/models")).toEqual({
      sessionId: "session-2",
      entryPath: "/models",
      referrerHost: null,
    });
  });

  it("does not renew or touch the session when looking back", () => {
    const { read, clock } = setup();
    read("/");
    clock.time = SESSION_IDLE_MS * 2;

    expect(read("/", { isLookBack: true }).sessionId).toBe("session-1");
    expect(read("/models").sessionId).toBe("session-2");
  });

  it("works in memory when the storage throws", () => {
    const { read } = setup(() => ({
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    }));
    read("/");

    expect(read("/models").sessionId).toBe("session-1");
  });
});

describe("the referrer of a session", () => {
  const staleStorage = () => {
    const storage = createStorage();
    storage.setItem(
      "gipiti:analytics-session",
      JSON.stringify({
        sessionId: "old",
        entryPath: "/",
        referrerHost: null,
        lastActiveAt: -SESSION_IDLE_MS,
      })
    );

    return storage;
  };

  it("is read for a renewal on the first read after a page load", () => {
    // Arrange
    const { read } = setup(staleStorage);

    // Act
    const session = read("/");

    // Assert
    expect(session).toMatchObject({ referrerHost: "ya.ru" });
    expect(session.sessionId).not.toBe("old");
  });

  it.each(["reload", "back_forward"])("is not read after a %s", (type) => {
    // Arrange
    const { read } = setup(staleStorage, type);

    // Act
    const session = read("/");

    // Assert
    expect(session.referrerHost).toBeNull();
  });
});

describe("toExternalHost", () => {
  it.each([
    ["https://google.com/x?q=1", "google.com"],
    ["https://gipiti.ru/models", null],
    ["", null],
    ["not a url", null],
  ])("reads %s", (referrer, expected) => {
    expect(toExternalHost(referrer, "gipiti.ru")).toBe(expected);
  });
});
