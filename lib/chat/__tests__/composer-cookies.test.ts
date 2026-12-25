import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  readProjectCookie,
  readWebSearchCookie,
  writeProjectCookie,
  writeWebSearchCookie,
} from "@/lib/chat/composer-cookies";

const PROJECT_ID = "33333333-3333-4333-8333-333333333333";
const YEAR_SECONDS = 31_536_000;

/** Records every assignment to `document.cookie`, as a browser would receive them. */
const writtenCookies: string[] = [];

beforeEach(() => {
  writtenCookies.length = 0;
  vi.stubGlobal("document", {
    set cookie(value: string) {
      writtenCookies.push(value);
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("writeWebSearchCookie", () => {
  it.each([
    [true, "1"],
    [false, "0"],
  ])("keeps %s for a year", (isEnabled, value) => {
    writeWebSearchCookie(isEnabled);

    expect(writtenCookies).toEqual([
      `web-search-enabled=${value}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`,
    ]);
  });
});

describe("writeProjectCookie", () => {
  it("keeps the project for a year", () => {
    writeProjectCookie(PROJECT_ID);

    expect(writtenCookies).toEqual([
      `chat-project=${PROJECT_ID}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`,
    ]);
  });

  it.each([
    ["no project", null],
    ["a value that is not an id", "x; domain=evil.example"],
  ])("removes the cookie for %s", (_name, projectId) => {
    writeProjectCookie(projectId);

    expect(writtenCookies).toEqual([
      "chat-project=; path=/; max-age=0; samesite=lax",
    ]);
  });
});

describe("reading the composer cookies", () => {
  it("has search on and no project when nothing is stored", () => {
    vi.stubGlobal("document", { cookie: "" });

    expect(readWebSearchCookie()).toBe(true);
    expect(readProjectCookie()).toBeNull();
  });

  it("reads the stored choices", () => {
    vi.stubGlobal("document", {
      cookie: `web-search-enabled=0; chat-project=${PROJECT_ID}`,
    });

    expect(readWebSearchCookie()).toBe(false);
    expect(readProjectCookie()).toBe(PROJECT_ID);
  });
});
