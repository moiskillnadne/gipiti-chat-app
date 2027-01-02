import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchPaymentIntentStatus } from "@/client/shared/api/payment-intent";
import {
  checkStatusWithDeadline,
  STATUS_CHECK_DEADLINE_MS,
} from "../check-status-with-deadline";

vi.mock("@/client/shared/api/payment-intent", () => ({
  fetchPaymentIntentStatus: vi.fn(),
}));

const INTENT_ID = "7f0c1b9e-3d1a-4c55-9a52-0d6f3b1c2e44";

describe("checkStatusWithDeadline", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(fetchPaymentIntentStatus).mockImplementation(
      (_intentId, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener("abort", () => reject(new Error("aborted")));
        })
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it("reads a request that hangs as unreachable", async () => {
    const checking = checkStatusWithDeadline(INTENT_ID, "account");

    await vi.advanceTimersByTimeAsync(STATUS_CHECK_DEADLINE_MS);

    await expect(checking).resolves.toEqual({
      kind: "unconfirmed",
      cause: "unreachable",
    });
  });

  it("stops with the caller's signal", async () => {
    const controller = new AbortController();
    const checking = checkStatusWithDeadline(
      INTENT_ID,
      "account",
      controller.signal
    );

    controller.abort();

    await expect(checking).resolves.toMatchObject({ cause: "unreachable" });
  });
});
