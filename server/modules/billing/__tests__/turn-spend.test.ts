import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createMemorySpendBackend,
  createTurnSpendLedger,
  type TurnSpendClaim,
} from "@/server/modules/billing/turn-spend";

const TTL_MS = 1000;

const claimOf = (
  overrides: Partial<TurnSpendClaim> & { turnId: string }
): TurnSpendClaim => ({
  userId: "user-1",
  spentMicroUsd: 0,
  stepClaimMicroUsd: 0,
  availableMicroUsd: 1000,
  ttlMs: TTL_MS,
  ...overrides,
});

describe("turn spend ledger (memory backend)", () => {
  const buildLedger = (clock: { now: number }) =>
    createTurnSpendLedger({
      backend: createMemorySpendBackend(),
      now: () => clock.now,
    });

  it("returns what the user's other turns have spent", async () => {
    // Arrange
    const ledger = buildLedger({ now: 0 });
    await ledger.claim(claimOf({ turnId: "a", spentMicroUsd: 100 }));
    await ledger.claim(claimOf({ turnId: "b", spentMicroUsd: 30 }));

    // Act
    const others = await ledger.claim(claimOf({ turnId: "c" }));
    const otherUser = await ledger.claim(
      claimOf({ turnId: "d", userId: "user-2" })
    );

    // Assert
    expect(others).toBe(130);
    expect(otherUser).toBe(0);
  });

  it("claims no more than the free money for a running step", async () => {
    // Arrange
    const ledger = buildLedger({ now: 0 });
    await ledger.claim(
      claimOf({
        turnId: "a",
        spentMicroUsd: 100,
        stepClaimMicroUsd: 5000,
      })
    );

    // Act
    const others = await ledger.claim(claimOf({ turnId: "b" }));

    // Assert: the whole 1000 available.
    expect(others).toBe(1000);
  });

  it("claims the step on top of what is spent", async () => {
    // Arrange
    const ledger = buildLedger({ now: 0 });
    await ledger.claim(
      claimOf({ turnId: "a", spentMicroUsd: 100, stepClaimMicroUsd: 300 })
    );

    // Act
    const others = await ledger.claim(claimOf({ turnId: "b" }));

    // Assert
    expect(others).toBe(400);
  });

  it("replaces the turn's own claim instead of adding to it", async () => {
    const ledger = buildLedger({ now: 0 });
    await ledger.claim(claimOf({ turnId: "a", spentMicroUsd: 100 }));
    await ledger.claim(claimOf({ turnId: "a", spentMicroUsd: 200 }));

    expect(await ledger.claim(claimOf({ turnId: "b" }))).toBe(200);
  });

  it("drops cleared and expired claims", async () => {
    // Arrange
    const clock = { now: 0 };
    const ledger = buildLedger(clock);
    await ledger.claim(claimOf({ turnId: "a", spentMicroUsd: 100 }));
    await ledger.claim(claimOf({ turnId: "b", spentMicroUsd: 30 }));

    // Act
    await ledger.clear({ userId: "user-1", turnId: "a" });
    const afterClear = await ledger.claim(claimOf({ turnId: "c" }));
    clock.now = TTL_MS;
    const afterExpiry = await ledger.claim(claimOf({ turnId: "d" }));

    // Assert
    expect(afterClear).toBe(30);
    expect(afterExpiry).toBe(0);
  });
});

describe("turn spend ledger with a failing backend", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("counts no other turns and never rejects", async () => {
    // Arrange
    const warn = vi.spyOn(console, "warn").mockImplementation(vi.fn());
    const fail = () => Promise.reject(new Error("redis down"));
    const ledger = createTurnSpendLedger({
      backend: { claim: fail, clear: fail },
    });

    // Act
    const others = await ledger.claim(claimOf({ turnId: "a" }));
    await ledger.clear({ userId: "user-1", turnId: "a" });

    // Assert
    expect(others).toBe(0);
    expect(warn).toHaveBeenCalledWith(
      "[turn-budget] ledger unavailable",
      expect.objectContaining({ userId: "user-1" })
    );
  });
});
