import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkStatusOnce,
  endOfPolling,
  readStatusResponse,
  stageFromPollResult,
} from "@/app/account/_components/top-up-poll-outcome";
import { fetchPaymentIntentStatus } from "@/client/shared/api/payment-intent";

vi.mock("@/client/shared/api/payment-intent", () => ({
  fetchPaymentIntentStatus: vi.fn(),
}));

const mockedFetchStatus = vi.mocked(fetchPaymentIntentStatus);

/** A status answer of the API with only what the dialog reads filled in. */
const statusAnswer = (
  status: string,
  balanceTotalMinor: number | null = null
) =>
  ({
    id: "intent-1",
    kind: "topup",
    status,
    amount: { amountMinor: 100_000, currencyCode: "RUB" },
    expiresAt: "2030-01-01T00:00:00.000Z",
    failureCode: null,
    subscription: null,
    balance:
      balanceTotalMinor === null
        ? null
        : {
            subscription: { amountMinor: 0, currencyCode: "RUB" },
            topup: { amountMinor: balanceTotalMinor, currencyCode: "RUB" },
            total: { amountMinor: balanceTotalMinor, currencyCode: "RUB" },
          },
  }) as Awaited<ReturnType<typeof fetchPaymentIntentStatus>>;

const payment = { intentId: "intent-1", amountMajor: 1000 };

describe("readStatusResponse", () => {
  it("reads a succeeded top-up with the new balance", () => {
    expect(readStatusResponse(statusAnswer("succeeded", 250_000))).toEqual({
      kind: "succeeded",
      balanceTotalMinor: 250_000,
    });
  });

  it("keeps polling on a failed status after the widget reported success: it is not a decline", () => {
    // The widget reported a payment, but a late fail notification marked the
    // intent failed before the pay notification arrived: the money may well
    // be charged, and the pay notification still credits a failed intent.
    expect(readStatusResponse(statusAnswer("failed"))).toBeNull();
  });

  it("does not read an expired intent as declined: the money may be charged", () => {
    expect(readStatusResponse(statusAnswer("expired"))).toEqual({
      kind: "unconfirmed",
      cause: "timeout",
    });
  });

  it.each(["pending", "processing", "verifying", "activating"] as const)(
    "keeps polling while the status is %s",
    (status) => {
      expect(readStatusResponse(statusAnswer(status))).toBeNull();
    }
  );
});

describe("endOfPolling", () => {
  it("reports an aborted poll so the stage is left alone", () => {
    expect(endOfPolling({ isAborted: true, hasReachedServer: true })).toEqual({
      kind: "aborted",
    });
  });

  it("reports a timeout when the server answered but never confirmed", () => {
    expect(endOfPolling({ isAborted: false, hasReachedServer: true })).toEqual({
      kind: "unconfirmed",
      cause: "timeout",
    });
  });

  it("reports an unreachable server when every request failed", () => {
    expect(endOfPolling({ isAborted: false, hasReachedServer: false })).toEqual(
      { kind: "unconfirmed", cause: "unreachable" }
    );
  });
});

describe("stageFromPollResult", () => {
  it("maps success to the success stage", () => {
    expect(
      stageFromPollResult(
        { kind: "succeeded", balanceTotalMinor: 5000 },
        payment
      )
    ).toEqual({ name: "success", amountMajor: 1000, balanceTotalMinor: 5000 });
  });

  it.each(["timeout", "unreachable", "stoppedWaiting"] as const)(
    "maps an unconfirmed result (%s) to the unconfirmed stage",
    (cause) => {
      expect(
        stageFromPollResult({ kind: "unconfirmed", cause }, payment)
      ).toEqual({
        name: "unconfirmed",
        intentId: "intent-1",
        amountMajor: 1000,
        cause,
        isChecking: false,
        hasRechecked: false,
      });
    }
  );

  it("leaves the stage alone after an aborted poll", () => {
    expect(stageFromPollResult({ kind: "aborted" }, payment)).toBeNull();
  });
});

describe("checkStatusOnce", () => {
  beforeEach(() => {
    mockedFetchStatus.mockReset();
  });

  it("returns a confirmed success with the new balance", async () => {
    mockedFetchStatus.mockResolvedValue(statusAnswer("succeeded", 7000));

    await expect(checkStatusOnce("intent-1", "account")).resolves.toEqual({
      kind: "succeeded",
      balanceTotalMinor: 7000,
    });
  });

  it("reports a failed status as unconfirmed, never as a decline", async () => {
    mockedFetchStatus.mockResolvedValue(statusAnswer("failed"));

    await expect(checkStatusOnce("intent-1", "account")).resolves.toEqual({
      kind: "unconfirmed",
      cause: "timeout",
    });
  });

  it("reports a still pending payment as a timeout", async () => {
    mockedFetchStatus.mockResolvedValue(statusAnswer("pending"));

    await expect(checkStatusOnce("intent-1", "account")).resolves.toEqual({
      kind: "unconfirmed",
      cause: "timeout",
    });
  });

  it("reports a network error as an unreachable server", async () => {
    mockedFetchStatus.mockRejectedValue(new TypeError("offline"));

    await expect(checkStatusOnce("intent-1", "account")).resolves.toEqual({
      kind: "unconfirmed",
      cause: "unreachable",
    });
  });

  it("reports an error answer as an unreachable server", async () => {
    mockedFetchStatus.mockRejectedValue(new ORPCError("TOO_MANY_REQUESTS"));

    await expect(checkStatusOnce("intent-1", "account")).resolves.toEqual({
      kind: "unconfirmed",
      cause: "unreachable",
    });
  });
});
