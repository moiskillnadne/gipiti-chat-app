import { describe, expect, it, vi } from "vitest";

import { hasFirstPaymentBonus } from "@/server/modules/referrals/has-first-payment-bonus";

const limit = vi.hoisted(() => vi.fn());

vi.mock("@/server/db/connection", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit }) }) }) },
}));

describe("hasFirstPaymentBonus", () => {
  it("answers false and logs when the database cannot be read", async () => {
    // Arrange
    const logged = vi.spyOn(console, "error").mockReturnValue(undefined);
    limit.mockRejectedValue(new Error("down"));

    // Act
    const hasBonus = await hasFirstPaymentBonus("user-1");

    // Assert
    expect(hasBonus).toBe(false);
    expect(logged).toHaveBeenCalledWith(
      "[referral] Could not read the first payment bonus",
      expect.objectContaining({ userId: "user-1" })
    );
    logged.mockRestore();
  });
});
