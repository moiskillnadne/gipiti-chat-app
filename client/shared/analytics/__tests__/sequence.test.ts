import { describe, expect, it } from "vitest";
import { createSequence } from "@/client/shared/analytics/sequence";

describe("createSequence", () => {
  it("continues across page loads of one tab", () => {
    // Arrange
    const entries = new Map<string, string>();
    const storage = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => {
        entries.set(key, value);
      },
    };
    const firstLoad = createSequence(() => storage);
    firstLoad();
    firstLoad();

    // Act
    const next = createSequence(() => storage)();

    // Assert
    expect(next).toBe(3);
  });

  it("still grows when the storage throws", () => {
    // Arrange
    const next = createSequence(() => {
      throw new Error("blocked");
    });

    // Act / Assert
    expect([next(), next()]).toEqual([1, 2]);
  });
});
