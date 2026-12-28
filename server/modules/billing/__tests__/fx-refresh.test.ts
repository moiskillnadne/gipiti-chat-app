import { beforeEach, describe, expect, it, vi } from "vitest";

import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import {
  alertIfFxRateStale,
  refreshFxRates,
} from "@/server/modules/billing/fx";

const state = vi.hoisted(() => ({
  stored: [] as { rate: string; fetchedAt: Date }[],
  inserted: [] as unknown[],
}));

vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
}));
vi.mock("@/server/db/connection", () => ({
  db: {
    select: (columns: Record<string, unknown>) => ({
      from: () => ({
        where: () =>
          "code" in columns
            ? Promise.resolve([{ code: "USD" }, { code: "RUB" }])
            : {
                orderBy: () => ({
                  limit: () => Promise.resolve(state.stored),
                }),
              },
      }),
    }),
    insert: () => ({
      values: (rows: unknown[]) => {
        state.inserted.push(...rows);
        return Promise.resolve();
      },
    }),
  },
}));

const NOW = new Date("2026-06-01T12:00:00Z");
const hoursAgo = (hours: number): Date =>
  new Date(NOW.getTime() - hours * 3_600_000);

const answer = (body: unknown, status = 200): void => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status }))
  );
};

describe("refreshFxRates", () => {
  beforeEach(() => {
    state.stored = [{ rate: "80", fetchedAt: hoursAgo(1) }];
    state.inserted = [];
    vi.mocked(scheduleOpsAlert).mockReset();
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it("stores a rate close to the last one, with a time limit", async () => {
    answer({ result: "success", rates: { RUB: 81 } });

    const result = await refreshFxRates(NOW);

    expect(result).toEqual({ updated: 1, failed: false });
    expect(state.inserted).toEqual([
      expect.objectContaining({ quoteCurrency: "RUB", rate: "81" }),
    ]);
    expect(vi.mocked(fetch).mock.calls[0][1]?.signal).toBeInstanceOf(
      AbortSignal
    );
  });

  it("does not store a jump against a recent rate and alerts", async () => {
    answer({ result: "success", rates: { RUB: 800 } });

    const result = await refreshFxRates(NOW);

    expect(result).toEqual({ updated: 0, failed: false, rejected: ["RUB"] });
    expect(state.inserted).toEqual([]);
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "fx-rate-jump",
        dedupeSeconds: 86_400,
      })
    );
  });

  it("alerts when an active currency is missing from the answer", async () => {
    answer({ result: "success", rates: {} });

    await refreshFxRates(NOW);

    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({ key: "fx-rate-missing", dedupeId: "RUB" })
    );
  });

  it.each([
    ["an HTTP error", {}, 503, "http_503"],
    ["a provider error", { result: "error" }, 200, "provider_error"],
    ["another shape", [], 200, "invalid_answer"],
    [
      "a zero rate",
      { result: "success", rates: { RUB: 0 } },
      200,
      "invalid_rate_RUB",
    ],
    [
      "a text rate",
      { result: "success", rates: { RUB: "80" } },
      200,
      "invalid_rate_RUB",
    ],
  ])("fails with a reason on %s", async (_name, body, status, reason) => {
    answer(body, status);

    const result = await refreshFxRates(NOW);

    expect(result).toEqual({
      updated: 0,
      failed: true,
      failureReason: reason,
    });
    expect(state.inserted).toEqual([]);
  });

  it("names a timeout", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new DOMException("timed out", "TimeoutError")))
    );

    const result = await refreshFxRates(NOW);

    expect(result.failureReason).toBe("TimeoutError");
  });
});

describe("alertIfFxRateStale", () => {
  beforeEach(() => {
    vi.mocked(scheduleOpsAlert).mockReset();
  });

  it("stays quiet for a rate of six hours", async () => {
    state.stored = [{ rate: "80", fetchedAt: hoursAgo(6) }];

    await alertIfFxRateStale(NOW);

    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it("leaves a rate refused by this run to the jump message", async () => {
    state.stored = [{ rate: "80", fetchedAt: hoursAgo(7) }];

    await alertIfFxRateStale(NOW, ["RUB"]);

    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it.each([
    ["older than six hours", [{ rate: "80", fetchedAt: hoursAgo(7) }]],
    ["missing", []],
  ])("alerts when the rate is %s", async (_name, stored) => {
    state.stored = stored;

    await alertIfFxRateStale(NOW);

    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({ key: "fx-rate-stale" })
    );
  });
});
