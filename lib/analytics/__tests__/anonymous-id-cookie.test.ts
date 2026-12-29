import { describe, expect, it } from "vitest";
import {
  parseAnonymousId,
  readAnonymousIdFromCookieHeader,
} from "@/lib/analytics/anonymous-id-cookie";

const ID = "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e";

describe("the anonymous id cookie", () => {
  it.each([
    [ID, ID],
    [ID.toUpperCase(), null],
    ["abc", null],
    [undefined, null],
  ])("parses %s", (value, expected) => {
    expect(parseAnonymousId(value)).toBe(expected);
  });

  it.each([
    [`a=1; gipiti_aid=${ID}; b=2`, ID],
    [`xgipiti_aid=${ID}`, null],
    ["gipiti_aid=nope", null],
    [null, null],
  ])("reads the header %s", (header, expected) => {
    expect(readAnonymousIdFromCookieHeader(header)).toBe(expected);
  });
});
