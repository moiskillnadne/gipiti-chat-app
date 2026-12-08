import { describe, expect, it } from "vitest";

import {
  API_KEY_LENGTH,
  API_KEY_PREFIX,
  generateApiKey,
  isWellFormedApiKey,
} from "@/server/modules/api-keys/key-format";

const BASE62_ONLY = /^[0-9A-Za-z]+$/;

describe("generateApiKey", () => {
  it("produces a 56-character key with the sk-gipiti- prefix", () => {
    const { secret } = generateApiKey();

    expect(secret).toHaveLength(56);
    expect(API_KEY_LENGTH).toBe(56);
    expect(secret.startsWith(API_KEY_PREFIX)).toBe(true);
  });

  it("uses only base62 characters after the prefix", () => {
    const { secret } = generateApiKey();

    expect(secret.slice(API_KEY_PREFIX.length)).toMatch(BASE62_ONLY);
  });

  it("derives the display prefix and last four from the key", () => {
    const { secret, keyPrefix, keyLast4 } = generateApiKey();

    expect(keyPrefix).toBe(secret.slice(0, API_KEY_PREFIX.length + 4));
    expect(keyLast4).toBe(secret.slice(-4));
  });

  it("generates 1000 unique, well-formed keys", () => {
    const secrets = Array.from({ length: 1000 }, () => generateApiKey().secret);

    expect(new Set(secrets).size).toBe(1000);
    expect(secrets.every(isWellFormedApiKey)).toBe(true);
  });
});

describe("isWellFormedApiKey", () => {
  it("accepts a freshly generated key", () => {
    expect(isWellFormedApiKey(generateApiKey().secret)).toBe(true);
  });

  it("rejects a key in which any single character was changed", () => {
    const { secret } = generateApiKey();

    const mutatedKeys = Array.from(
      { length: secret.length - API_KEY_PREFIX.length },
      (_, offset) => {
        const position = API_KEY_PREFIX.length + offset;
        const replacement = secret[position] === "a" ? "b" : "a";

        return `${secret.slice(0, position)}${replacement}${secret.slice(position + 1)}`;
      }
    );

    expect(mutatedKeys.some(isWellFormedApiKey)).toBe(false);
  });

  it("rejects a wrong prefix", () => {
    const { secret } = generateApiKey();

    expect(isWellFormedApiKey(secret.replace("sk-gipiti-", "sk-other--"))).toBe(
      false
    );
  });

  it("rejects a key that is too short or too long", () => {
    const { secret } = generateApiKey();

    expect(isWellFormedApiKey(secret.slice(0, -1))).toBe(false);
    expect(isWellFormedApiKey(`${secret}0`)).toBe(false);
  });

  it.each([
    ["an empty string", ""],
    ["only the prefix", API_KEY_PREFIX],
    ["a very long string", "x".repeat(1_000_000)],
    ["non-ASCII text", "sk-gipiti-Привет, мир 🙂".repeat(5)],
    ["a lone surrogate", "\uD800".repeat(56)],
    ["a NUL byte", `${API_KEY_PREFIX}\u0000`.padEnd(56, "0")],
  ])("never throws and rejects %s", (_label, garbage) => {
    expect(() => isWellFormedApiKey(garbage)).not.toThrow();
    expect(isWellFormedApiKey(garbage)).toBe(false);
  });
});
