import { describe, expect, it } from "vitest";

import { stripCacheTtl } from "@/server/modules/public-api/strip-cache-ttl";

describe("stripCacheTtl", () => {
  it("removes ttl from a top-level cache_control and keeps its type", () => {
    expect(
      stripCacheTtl({ cache_control: { type: "ephemeral", ttl: "1h" }, a: 1 })
    ).toEqual({ cache_control: { type: "ephemeral" }, a: 1 });
  });

  it.each([["ephemeral"], [["ttl", "1h"]]])(
    "passes a cache_control that is not an object unchanged (%j)",
    (cacheControl) => {
      // Arrange
      const body = { messages: [{ cache_control: cacheControl }] };

      // Act / Assert
      expect(stripCacheTtl(body)).toEqual(body);
    }
  );

  it("leaves camelCase cacheControl alone: the gateway ignores that form (spike)", () => {
    // Arrange
    const body = { cacheControl: { type: "ephemeral", ttl: "1h" } };

    // Act / Assert
    expect(stripCacheTtl(body)).toEqual(body);
  });

  it("does not mutate its input", () => {
    // Arrange
    const body = { cache_control: { ttl: "1h" } };

    // Act
    stripCacheTtl(body);

    // Assert
    expect(body).toEqual({ cache_control: { ttl: "1h" } });
  });
});
