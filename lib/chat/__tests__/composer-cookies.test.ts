import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  readWebSearchCookie,
  writeWebSearchCookie,
} from "@/lib/chat/composer-cookies";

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

describe("reading the composer cookies", () => {
  it("has search on when nothing is stored", () => {
    vi.stubGlobal("document", { cookie: "" });

    expect(readWebSearchCookie()).toBe(true);
  });

  it("reads the stored choice", () => {
    vi.stubGlobal("document", { cookie: "web-search-enabled=0" });

    expect(readWebSearchCookie()).toBe(false);
  });
});
