import { describe, expect, it } from "vitest";

import { isValidIdempotencyKey } from "@/server/modules/payments/payment-intent-policy";

describe("isValidIdempotencyKey", () => {
  it.each([
    ["the shortest key", "a".repeat(16)],
    ["the longest key", "Z".repeat(128)],
    ["a uuid", "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e"],
    ["underscores", "key_with_underscores_1"],
  ])("accepts %s", (_name, key) => {
    // Act / Assert
    expect(isValidIdempotencyKey(key)).toBe(true);
  });

  it.each([
    ["one character short", "a".repeat(15)],
    ["one character long", "a".repeat(129)],
    ["a space", "0123456789abcdef 0123"],
    ["a dot", "0123456789abcdef.0123"],
    ["a newline", "0123456789abcdef0123\n"],
    ["non-ASCII letters", "ключ-идемпотентности-1"],
    ["an empty string", ""],
  ])("refuses a key with %s", (_name, key) => {
    // Act / Assert
    expect(isValidIdempotencyKey(key)).toBe(false);
  });
});
