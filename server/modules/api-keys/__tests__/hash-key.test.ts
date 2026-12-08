import { describe, expect, it } from "vitest";

import { hashApiKey } from "@/server/modules/api-keys/hash-key";

describe("hashApiKey", () => {
  it("returns the known SHA-256 hex of the input", () => {
    expect(hashApiKey("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
  });

  it("is deterministic and 64 characters long", () => {
    expect(hashApiKey("sk-gipiti-x")).toBe(hashApiKey("sk-gipiti-x"));
    expect(hashApiKey("sk-gipiti-x")).toHaveLength(64);
  });
});
