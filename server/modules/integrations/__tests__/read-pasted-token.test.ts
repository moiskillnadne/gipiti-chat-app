import { describe, expect, it } from "vitest";

import { readPastedToken } from "@/server/modules/integrations/read-pasted-token";

describe("readPastedToken", () => {
  it.each([
    ["abc.DEF-123_~+/=", "abc.DEF-123_~+/="],
    ["  abc123\n", "abc123"],
    ["Bearer abc123", "abc123"],
    ["bearer   abc123", "abc123"],
    ["OAuth y0_abc123", "y0_abc123"],
    [` Bearer ${"a".repeat(4096)} `, "a".repeat(4096)],
  ])("reads %j", (pasted, token) => {
    expect(readPastedToken(pasted)).toBe(token);
  });

  it.each([
    ["nothing", ""],
    ["spaces", "   "],
    ["a space inside", "abc 123"],
    ["a line break inside", "abc\r\nX-Injected: 1"],
    ["a control character", "abc\u0000def"],
    ["delete", "abc\u007f"],
    ["a letter outside ASCII", "токен"],
    ["an invisible character", "abc\u200bdef"],
    ["more than 4096 characters", "a".repeat(4097)],
  ])("refuses %s", (_case, pasted) => {
    expect(readPastedToken(pasted)).toBeNull();
  });
});
