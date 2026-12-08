import { randomUUID } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  type ApiBudgetHoldBackend,
  createApiBudgetHoldStore,
} from "../api-budget-holds";

/**
 * The behaviour every hold backend must have. Used by the unit tests (memory
 * backend, Redis backend over a JavaScript fake) and by the integration test
 * that runs the real Lua script against a real Redis.
 *
 * The clock starts at the real time, because a real Redis expires keys by the
 * absolute timestamp the script sets; tests move it forward from there.
 */

const TTL_MS = 600_000;
const LONG_TTL_MS = 900_000;
const SHORT_TTL_MS = 120_000;

type SuiteOptions = {
  /** Called after each test with every user and key id the test used. */
  cleanup?: (ids: string[]) => Promise<void>;
};

export const describeApiBudgetHoldBackend = (
  label: string,
  createBackend: () => ApiBudgetHoldBackend,
  { cleanup }: SuiteOptions = {}
): void => {
  describe(`API budget holds on the ${label} backend`, () => {
    const clock = { startMs: 0, nowMs: 0 };
    let holdCounter = 0;
    let usedIds: string[] = [];
    let store: ReturnType<typeof createApiBudgetHoldStore>;
    let userId: string;
    let keyId: string;

    const newId = (): string => {
      const id = randomUUID();
      usedIds.push(id);
      return id;
    };

    const reserve = (
      overrides: Partial<Parameters<typeof store.reserve>[0]> = {}
    ) =>
      store.reserve({
        userId,
        apiKeyId: keyId,
        wantedMinor: 1000,
        minimumMinor: 100,
        accountAvailableMinor: 5000,
        keyRemainingMinor: null,
        ttlMs: TTL_MS,
        ...overrides,
      });

    beforeEach(() => {
      clock.startMs = Date.now();
      clock.nowMs = clock.startMs;
      holdCounter = 0;
      usedIds = [];
      userId = newId();
      keyId = newId();
      store = createApiBudgetHoldStore({
        backend: createBackend(),
        now: () => clock.nowMs,
        generateHoldId: () => `hold-${randomUUID()}-${++holdCounter}`,
      });
    });

    afterEach(async () => {
      await cleanup?.(usedIds);
    });

    it("holds the wanted amount when enough is free", async () => {
      const result = await reserve();

      expect(result).toMatchObject({ kind: "held", heldMinor: 1000 });
    });

    it("holds only what is free when that is less than wanted but above the minimum", async () => {
      await reserve({ wantedMinor: 4500 });

      const second = await reserve({ wantedMinor: 4500 });

      expect(second).toMatchObject({ kind: "held", heldMinor: 500 });
    });

    it("refuses on the account side below the minimum and writes nothing", async () => {
      await reserve({ wantedMinor: 4950, minimumMinor: 10 });

      const refused = await reserve({ wantedMinor: 1000, minimumMinor: 100 });
      // The refusal wrote no hold: a smaller request still sees the same 50.
      const smaller = await reserve({ wantedMinor: 50, minimumMinor: 10 });

      expect(refused).toEqual({
        kind: "short",
        side: "account",
        freeMinor: 50,
      });
      expect(smaller).toMatchObject({ kind: "held", heldMinor: 50 });
    });

    it("refuses on the key side below the minimum and reports the key's free amount", async () => {
      await reserve({
        keyRemainingMinor: 1000,
        wantedMinor: 950,
        minimumMinor: 10,
      });

      const refused = await reserve({
        keyRemainingMinor: 1000,
        wantedMinor: 500,
        minimumMinor: 100,
      });

      expect(refused).toEqual({ kind: "short", side: "key", freeMinor: 50 });
    });

    it("limits a hold to the key's remaining amount when the account has more", async () => {
      const result = await reserve({
        keyRemainingMinor: 300,
        wantedMinor: 1000,
        accountAvailableMinor: 5000,
      });

      expect(result).toMatchObject({ kind: "held", heldMinor: 300 });
    });

    it("reports the account as short when both sides are short", async () => {
      const result = await reserve({
        accountAvailableMinor: 50,
        keyRemainingMinor: 20,
        minimumMinor: 100,
      });

      expect(result).toMatchObject({ kind: "short", side: "account" });
    });

    it("counts the holds of other keys of the same account against the account", async () => {
      await reserve({ apiKeyId: newId(), wantedMinor: 4000 });

      const other = await reserve({
        apiKeyId: newId(),
        wantedMinor: 4000,
        minimumMinor: 100,
      });

      expect(other).toMatchObject({ kind: "held", heldMinor: 1000 });
    });

    it("does not count another account's holds", async () => {
      await reserve({ userId: newId(), apiKeyId: newId(), wantedMinor: 4000 });

      const result = await reserve({ wantedMinor: 4000 });

      expect(result).toMatchObject({ kind: "held", heldMinor: 4000 });
    });

    it("does not refuse a key without a limit on the key side", async () => {
      const results: Awaited<ReturnType<typeof reserve>>[] = [];
      for (let index = 0; index < 5; index++) {
        results.push(
          await reserve({
            accountAvailableMinor: 10_000,
            keyRemainingMinor: null,
            wantedMinor: 900,
          })
        );
      }

      expect(results.map((result) => result.kind)).toEqual([
        "held",
        "held",
        "held",
        "held",
        "held",
      ]);
    });

    it("frees the amount on release", async () => {
      const first = await reserve({ wantedMinor: 5000 });
      expect(first.kind).toBe("held");

      if (first.kind === "held") {
        await first.release();
      }
      const next = await reserve({ wantedMinor: 5000 });

      expect(next).toMatchObject({ kind: "held", heldMinor: 5000 });
    });

    it("releasing twice frees the hold once", async () => {
      const first = await reserve({ wantedMinor: 3000 });
      const second = await reserve({ wantedMinor: 2000 });
      expect(second.kind).toBe("held");

      if (first.kind === "held") {
        await first.release();
        await first.release();
      }
      const third = await reserve({ wantedMinor: 5000 });

      expect(third).toMatchObject({ kind: "held", heldMinor: 3000 });
    });

    it("drops a hold once its TTL has passed", async () => {
      await reserve({ wantedMinor: 5000 });

      clock.nowMs = clock.startMs + TTL_MS - 1;
      const before = await reserve({ wantedMinor: 5000 });
      clock.nowMs = clock.startMs + TTL_MS + 1;
      const after = await reserve({ wantedMinor: 5000 });

      expect(before.kind).toBe("short");
      expect(after).toMatchObject({ kind: "held", heldMinor: 5000 });
    });

    it("keeps a longer hold when a later request has a shorter TTL", async () => {
      // Arrange: A holds 3000 for 15 minutes, B holds 1000 for 2 minutes.
      await reserve({ wantedMinor: 3000, ttlMs: LONG_TTL_MS });
      await reserve({ wantedMinor: 1000, ttlMs: SHORT_TTL_MS });

      // Act: B's TTL has passed, A's has not.
      clock.nowMs = clock.startMs + SHORT_TTL_MS + 1;
      const next = await reserve({ wantedMinor: 5000, ttlMs: SHORT_TTL_MS });

      // Assert: only B's 1000 came free; A's 3000 is still held.
      expect(next).toMatchObject({ kind: "held", heldMinor: 2000 });
    });

    it("never holds more than the account has across parallel reservations", async () => {
      const results = await Promise.all(
        Array.from({ length: 10 }, () =>
          reserve({ wantedMinor: 5000, minimumMinor: 1 })
        )
      );

      const totalHeld = results.reduce(
        (sum, result) => sum + (result.kind === "held" ? result.heldMinor : 0),
        0
      );
      expect(totalHeld).toBe(5000);
    });
  });
};
