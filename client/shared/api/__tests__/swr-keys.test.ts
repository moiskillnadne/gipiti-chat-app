import { describe, expect, it } from "vitest";

import { getTransactionPageKey } from "@/client/shared/api/swr-keys";

describe("getTransactionPageKey", () => {
  it("has a slot for the source, null when unfiltered", () => {
    // Act
    const key = getTransactionPageKey("cursor-1");

    // Assert
    expect(key.at(-1)).toBeNull();
    expect(key.at(-2)).toBe("cursor-1");
  });

  it("gives each source its own cache key", () => {
    // Act
    const keys = [null, "chat", "api"].map((source) =>
      JSON.stringify(
        getTransactionPageKey(null, source as "chat" | "api" | null)
      )
    );

    // Assert
    expect(new Set(keys).size).toBe(3);
  });
});
