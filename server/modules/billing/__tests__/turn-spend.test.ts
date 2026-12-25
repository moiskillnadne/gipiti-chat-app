import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createMemorySpendBackend,
  createTurnSpendLedger,
  NO_OTHER_CLAIMS,
  type TurnSpendClaim,
} from "@/server/modules/billing/turn-spend";

const TTL_MS = 1000;

const claimOf = (
  overrides: Partial<TurnSpendClaim> & { turnId: string }
): TurnSpendClaim => ({
  userId: "user-1",
  spentMicroUsd: 0,
  expectedStepMicroUsd: 0,
  ceilingStepMicroUsd: 0,
  availableMicroUsd: 1000,
  ttlMs: TTL_MS,
  ...overrides,
});

const both = (amountMicroUsd: number) => ({
  expectedMicroUsd: amountMicroUsd,
  ceilingMicroUsd: amountMicroUsd,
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
    expect(others).toEqual(both(130));
    expect(otherUser).toEqual(NO_OTHER_CLAIMS);
  });

  it("claims no more than the free money for a running step", async () => {
    // Arrange
    const ledger = buildLedger({ now: 0 });
    await ledger.claim(
      claimOf({
        turnId: "a",
        spentMicroUsd: 100,
        expectedStepMicroUsd: 200,
        ceilingStepMicroUsd: 5000,
      })
    );

    // Act
    const others = await ledger.claim(claimOf({ turnId: "b" }));

    // Assert: the ceiling takes the whole 1000 available.
    expect(others).toEqual({ expectedMicroUsd: 300, ceilingMicroUsd: 1000 });
  });

  it("claims the step on top of what is spent", async () => {
    // Arrange
    const ledger = buildLedger({ now: 0 });
    await ledger.claim(
      claimOf({
        turnId: "a",
        spentMicroUsd: 100,
        expectedStepMicroUsd: 200,
        ceilingStepMicroUsd: 300,
      })
    );

    // Act
    const others = await ledger.claim(claimOf({ turnId: "b" }));

    // Assert
    expect(others).toEqual({ expectedMicroUsd: 300, ceilingMicroUsd: 400 });
  });

  it("bounds each claim by what the matching claims leave free", async () => {
    // Arrange: a takes 100 as expected and all 1000 as its ceiling.
    const ledger = buildLedger({ now: 0 });
    const step = { expectedStepMicroUsd: 100, ceilingStepMicroUsd: 5000 };
    await ledger.claim(claimOf({ turnId: "a", ...step }));
    await ledger.claim(claimOf({ turnId: "b", ...step }));

    // Act
    const others = await ledger.claim(claimOf({ turnId: "c" }));

    // Assert: b found no ceiling money left, but 900 of the expected.
    expect(others).toEqual({ expectedMicroUsd: 200, ceilingMicroUsd: 1000 });
  });

  it("replaces the turn's own claim instead of adding to it", async () => {
    const ledger = buildLedger({ now: 0 });
    await ledger.claim(claimOf({ turnId: "a", spentMicroUsd: 100 }));
    await ledger.claim(claimOf({ turnId: "a", spentMicroUsd: 200 }));

    expect(await ledger.claim(claimOf({ turnId: "b" }))).toEqual(both(200));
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
    expect(afterClear).toEqual(both(30));
    expect(afterExpiry).toEqual(NO_OTHER_CLAIMS);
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
    expect(others).toEqual(NO_OTHER_CLAIMS);
    expect(warn).toHaveBeenCalledWith(
      "[turn-budget] ledger unavailable",
      expect.objectContaining({ userId: "user-1" })
    );
  });
});
