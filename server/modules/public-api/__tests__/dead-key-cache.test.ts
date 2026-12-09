import { describe, expect, it } from "vitest";

import { createDeadKeyCache, type DeadKey } from "../dead-key-cache";

const deadKey = (apiKeyId: string): DeadKey => ({
  kind: "revoked",
  apiKeyId,
  userId: "3f0c1b7e-7c0a-4a52-9d1b-1d2a3b4c5d6e",
  shouldAnswerErrorsAsText: false,
  revokedReason: null,
});

describe("createDeadKeyCache", () => {
  it("returns what it was told about a hash", () => {
    // Arrange
    const cache = createDeadKeyCache();

    // Act
    cache.remember("hash-a", deadKey("key-a"));

    // Assert
    expect(cache.get("hash-a")).toEqual(deadKey("key-a"));
    expect(cache.get("hash-b")).toBeUndefined();
  });

  it("drops the oldest entry once it is full", () => {
    // Arrange
    const cache = createDeadKeyCache(2);

    // Act
    cache.remember("hash-a", deadKey("key-a"));
    cache.remember("hash-b", deadKey("key-b"));
    cache.remember("hash-c", deadKey("key-c"));

    // Assert
    expect(cache.get("hash-a")).toBeUndefined();
    expect(cache.get("hash-b")).toEqual(deadKey("key-b"));
    expect(cache.get("hash-c")).toEqual(deadKey("key-c"));
  });

  it("does not evict anything when a known hash is remembered again", () => {
    // Arrange
    const cache = createDeadKeyCache(2);
    cache.remember("hash-a", deadKey("key-a"));
    cache.remember("hash-b", deadKey("key-b"));

    // Act
    cache.remember("hash-b", deadKey("key-b"));

    // Assert
    expect(cache.get("hash-a")).toEqual(deadKey("key-a"));
    expect(cache.get("hash-b")).toEqual(deadKey("key-b"));
  });
});
