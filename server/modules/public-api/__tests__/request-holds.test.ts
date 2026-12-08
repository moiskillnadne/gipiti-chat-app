import { describe, expect, it, vi } from "vitest";

import { createRequestHolds } from "@/server/modules/public-api/request-holds";

describe("createRequestHolds", () => {
  it("releases the budget first, then the slot, once", async () => {
    // Arrange
    const order: string[] = [];
    const holds = createRequestHolds({
      budget: {
        release: () => {
          order.push("budget");

          return Promise.resolve();
        },
      },
      slot: {
        release: () => {
          order.push("slot");

          return Promise.resolve();
        },
      },
    });

    // Act
    await Promise.all([holds.release(), holds.release()]);
    await holds.release();

    // Assert
    expect(order).toEqual(["budget", "slot"]);
  });

  it("releases the slot even when the budget release throws", async () => {
    // Arrange
    vi.spyOn(console, "error").mockReturnValue(undefined);
    const slotRelease = vi.fn().mockResolvedValue(undefined);
    const holds = createRequestHolds({
      budget: { release: () => Promise.reject(new Error("redis")) },
      slot: { release: slotRelease },
    });

    // Act
    await expect(holds.release()).resolves.toBeUndefined();

    // Assert
    expect(slotRelease).toHaveBeenCalledOnce();
  });
});
