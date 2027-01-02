import { ORPCError } from "@orpc/client";
import { describe, expect, it, vi } from "vitest";

import {
  abortablePause,
  type FollowedStatus,
  followPayment,
  readOutcomeAfterWidget,
} from "@/app/(auth)/manage-subscription/utils/follow-payment";

const START = new Date("2030-01-01T12:00:00.000Z").getTime();
const FAR_FUTURE = "2030-01-01T18:00:00.000Z";
const INTERVAL_MS = 2000;
const DEADLINE_MS = 30_000;

const pending: FollowedStatus = { status: "pending", failureCode: null };
const answer = (status: string, failureCode: string | null = null) => ({
  status,
  failureCode,
});

/** A clock the fake pause advances, so no real time passes. */
const createFakeTime = () => {
  let current = START;
  const pauses: number[] = [];

  return {
    now: () => current,
    pauses,
    pause: vi.fn((milliseconds: number) => {
      pauses.push(milliseconds);
      current += milliseconds;
      return Promise.resolve();
    }),
  };
};

describe("followPayment", () => {
  it("ends as succeeded when the server says so", async () => {
    // Arrange
    const time = createFakeTime();
    const fetchStatus = vi
      .fn()
      .mockResolvedValueOnce(pending)
      .mockResolvedValueOnce(answer("succeeded"));

    // Act
    const outcome = await followPayment({
      fetchStatus,
      intentId: "intent",
      expiresAt: FAR_FUTURE,
      deadlineMs: DEADLINE_MS,
      pollIntervalMs: INTERVAL_MS,
      now: time.now,
      pause: time.pause,
    });

    // Assert
    expect(outcome).toEqual({ kind: "succeeded" });
    expect(fetchStatus).toHaveBeenCalledTimes(2);
    expect(time.pauses).toEqual([INTERVAL_MS]);
  });

  it("reports every status it sees, including one it does not know", async () => {
    // Arrange
    const time = createFakeTime();
    const seen: string[] = [];
    const fetchStatus = vi
      .fn()
      .mockResolvedValueOnce(answer("refunded"))
      .mockResolvedValueOnce(answer("succeeded"));

    // Act
    const outcome = await followPayment({
      fetchStatus,
      intentId: "intent",
      expiresAt: FAR_FUTURE,
      deadlineMs: DEADLINE_MS,
      pollIntervalMs: INTERVAL_MS,
      onStatus: (status) => seen.push(status),
      now: time.now,
      pause: time.pause,
    });

    // Assert: an unknown status keeps polling
    expect(seen).toEqual(["refunded", "succeeded"]);
    expect(outcome).toEqual({ kind: "succeeded" });
  });

  it("keeps following after failed, so a second card can still succeed", async () => {
    // Arrange
    const time = createFakeTime();
    const fetchStatus = vi
      .fn()
      .mockResolvedValueOnce(answer("failed", "declined"))
      .mockResolvedValueOnce(answer("succeeded"));

    // Act
    const outcome = await followPayment({
      fetchStatus,
      intentId: "intent",
      expiresAt: FAR_FUTURE,
      deadlineMs: DEADLINE_MS,
      pollIntervalMs: INTERVAL_MS,
      now: time.now,
      pause: time.pause,
    });

    // Assert
    expect(outcome).toEqual({ kind: "succeeded" });
  });

  it("does not call a failed payment final while the intent has not expired", async () => {
    // Arrange
    const time = createFakeTime();
    const fetchStatus = vi.fn().mockResolvedValue(answer("failed", "declined"));

    // Act
    const outcome = await followPayment({
      fetchStatus,
      intentId: "intent",
      expiresAt: FAR_FUTURE,
      deadlineMs: DEADLINE_MS,
      pollIntervalMs: INTERVAL_MS,
      now: time.now,
      pause: time.pause,
    });

    // Assert
    expect(outcome).toEqual({ kind: "timed_out" });
  });

  it("ends as failed with the failure code once the intent expires", async () => {
    // Arrange
    const time = createFakeTime();
    const fetchStatus = vi.fn().mockResolvedValue(answer("failed", "declined"));

    // Act
    const outcome = await followPayment({
      fetchStatus,
      intentId: "intent",
      expiresAt: new Date(START + INTERVAL_MS).toISOString(),
      deadlineMs: DEADLINE_MS,
      pollIntervalMs: INTERVAL_MS,
      now: time.now,
      pause: time.pause,
    });

    // Assert
    expect(outcome).toEqual({ kind: "failed", failureCode: "declined" });
  });

  it("ends as expired when the server says expired", async () => {
    // Arrange
    const time = createFakeTime();
    const fetchStatus = vi.fn().mockResolvedValue(answer("expired"));

    // Act
    const outcome = await followPayment({
      fetchStatus,
      intentId: "intent",
      expiresAt: FAR_FUTURE,
      deadlineMs: DEADLINE_MS,
      pollIntervalMs: INTERVAL_MS,
      now: time.now,
      pause: time.pause,
    });

    // Assert
    expect(outcome).toEqual({ kind: "expired" });
  });

  it("ends as expired by the intent's own expiry, without asking the server", async () => {
    // Arrange
    const time = createFakeTime();
    const fetchStatus = vi.fn().mockResolvedValue(pending);

    // Act
    const outcome = await followPayment({
      fetchStatus,
      intentId: "intent",
      expiresAt: "2030-01-01T11:59:00.000Z",
      deadlineMs: DEADLINE_MS,
      pollIntervalMs: INTERVAL_MS,
      now: time.now,
      pause: time.pause,
    });

    // Assert
    expect(outcome).toEqual({ kind: "expired" });
    expect(fetchStatus).not.toHaveBeenCalled();
  });

  it("gives up after the deadline while the payment stays pending", async () => {
    // Arrange
    const time = createFakeTime();
    const fetchStatus = vi.fn().mockResolvedValue(pending);

    // Act
    const outcome = await followPayment({
      fetchStatus,
      intentId: "intent",
      expiresAt: FAR_FUTURE,
      deadlineMs: DEADLINE_MS,
      pollIntervalMs: INTERVAL_MS,
      now: time.now,
      pause: time.pause,
    });

    // Assert: 15 reads, 2 s apart, 30 s in all
    expect(outcome).toEqual({ kind: "timed_out" });
    expect(fetchStatus).toHaveBeenCalledTimes(15);
    expect(time.now() - START).toBe(DEADLINE_MS);
  });

  it("waits as long as a 429 asks, but never past the deadline", async () => {
    // Arrange
    const time = createFakeTime();
    const rateLimited = new ORPCError("TOO_MANY_REQUESTS", {
      data: { retryAfterSeconds: 25 },
    });
    const fetchStatus = vi.fn().mockRejectedValue(rateLimited);

    // Act
    const outcome = await followPayment({
      fetchStatus,
      intentId: "intent",
      expiresAt: FAR_FUTURE,
      deadlineMs: DEADLINE_MS,
      pollIntervalMs: INTERVAL_MS,
      now: time.now,
      pause: time.pause,
    });

    // Assert: 25 s as asked, then only the 5 s left, not another 25
    expect(time.pauses).toEqual([25_000, 5000]);
    expect(outcome).toEqual({ kind: "timed_out" });
    expect(time.now() - START).toBe(DEADLINE_MS);
  });

  it("retries a failed read and reports it", async () => {
    // Arrange
    const time = createFakeTime();
    const onError = vi.fn();
    const boom = new TypeError("offline");
    const fetchStatus = vi
      .fn()
      .mockRejectedValueOnce(boom)
      .mockResolvedValueOnce(answer("succeeded"));

    // Act
    const outcome = await followPayment({
      fetchStatus,
      intentId: "intent",
      expiresAt: FAR_FUTURE,
      deadlineMs: DEADLINE_MS,
      pollIntervalMs: INTERVAL_MS,
      onError,
      now: time.now,
      pause: time.pause,
    });

    // Assert
    expect(onError).toHaveBeenCalledWith(boom);
    expect(outcome).toEqual({ kind: "succeeded" });
  });

  it("ends as aborted when the signal aborts during a pause", async () => {
    // Arrange
    const controller = new AbortController();
    const time = createFakeTime();
    const fetchStatus = vi.fn().mockResolvedValue(pending);
    const pause = vi.fn((_milliseconds: number, signal?: AbortSignal) => {
      controller.abort();
      return abortablePause(1_000_000, signal);
    });

    // Act
    const outcome = await followPayment({
      fetchStatus,
      intentId: "intent",
      expiresAt: FAR_FUTURE,
      deadlineMs: DEADLINE_MS,
      pollIntervalMs: INTERVAL_MS,
      signal: controller.signal,
      now: time.now,
      pause,
    });

    // Assert: the pause returned at once and no second read was made
    expect(outcome).toEqual({ kind: "aborted" });
    expect(fetchStatus).toHaveBeenCalledTimes(1);
  });

  it("ends as aborted when a read is cancelled", async () => {
    // Arrange
    const time = createFakeTime();
    const fetchStatus = vi
      .fn()
      .mockRejectedValue(new DOMException("aborted", "AbortError"));

    // Act
    const outcome = await followPayment({
      fetchStatus,
      intentId: "intent",
      expiresAt: FAR_FUTURE,
      deadlineMs: DEADLINE_MS,
      pollIntervalMs: INTERVAL_MS,
      now: time.now,
      pause: time.pause,
    });

    // Assert
    expect(outcome).toEqual({ kind: "aborted" });
  });
});

describe("abortablePause", () => {
  it("returns at once for a signal that is already aborted", async () => {
    // Arrange
    const controller = new AbortController();
    controller.abort();

    // Act and Assert
    await expect(
      abortablePause(1_000_000, controller.signal)
    ).resolves.toBeUndefined();
  });
});

describe("readOutcomeAfterWidget", () => {
  it("reads an expiry after a reported payment as unconfirmed", () => {
    expect(readOutcomeAfterWidget({ kind: "expired" }, true)).toEqual({
      kind: "timed_out",
    });
  });

  it("reads a failure after a reported payment as unconfirmed", () => {
    const failed = { kind: "failed", failureCode: "declined" } as const;

    expect(readOutcomeAfterWidget(failed, true)).toEqual({ kind: "timed_out" });
    expect(readOutcomeAfterWidget(failed, false)).toEqual(failed);
  });

  it("leaves every other outcome as it is", () => {
    expect(readOutcomeAfterWidget({ kind: "expired" }, false)).toEqual({
      kind: "expired",
    });
    expect(readOutcomeAfterWidget({ kind: "succeeded" }, true)).toEqual({
      kind: "succeeded",
    });
  });
});
