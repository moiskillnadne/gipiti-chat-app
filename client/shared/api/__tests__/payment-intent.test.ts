import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createIdempotencyKey,
  getRateLimitWaitMs,
  PAYMENT_POLL_INTERVAL_MS,
  startPaymentIntent,
} from "@/client/shared/api/payment-intent";

const { createMock } = vi.hoisted(() => ({ createMock: vi.fn() }));

vi.mock("@/client/shared/api/orpc-client", () => ({
  api: { paymentIntents: { create: createMock, get: vi.fn() } },
}));

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const SUBSCRIPTION_REQUEST = {
  kind: "subscription",
  planCode: "basic_monthly",
} as const;

describe("createIdempotencyKey", () => {
  it("gives a key the API accepts, and a different one each time", () => {
    // Act
    const first = createIdempotencyKey();
    const second = createIdempotencyKey();

    // Assert
    expect(first).toMatch(IDEMPOTENCY_KEY_PATTERN);
    expect(second).not.toBe(first);
  });
});

describe("createIdempotencyKey without crypto.randomUUID", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("falls back to 32 hex characters the API accepts, a new one each time", () => {
    // Arrange
    vi.stubGlobal("crypto", {
      getRandomValues: globalThis.crypto.getRandomValues.bind(
        globalThis.crypto
      ),
    });

    // Act
    const first = createIdempotencyKey();
    const second = createIdempotencyKey();

    // Assert
    expect(first).toMatch(IDEMPOTENCY_KEY_PATTERN);
    expect(first).toHaveLength(32);
    expect(second).not.toBe(first);
  });
});

describe("startPaymentIntent", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    createMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sends the key as the Idempotency-Key header and the request as the body", async () => {
    // Arrange
    createMock.mockResolvedValue({ id: "intent" });

    // Act
    const intent = await startPaymentIntent(
      SUBSCRIPTION_REQUEST,
      "key-1234567890abcd"
    );

    // Assert
    expect(intent).toEqual({ id: "intent" });
    expect(createMock).toHaveBeenCalledOnce();
    expect(createMock).toHaveBeenCalledWith({
      headers: { "idempotency-key": "key-1234567890abcd" },
      body: SUBSCRIPTION_REQUEST,
    });
  });

  it("repeats a request whose answer was lost, once, with the same key", async () => {
    // Arrange
    createMock
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ id: "intent" });

    // Act
    const pending = startPaymentIntent(
      SUBSCRIPTION_REQUEST,
      "key-1234567890abcd"
    );
    await vi.runAllTimersAsync();
    const intent = await pending;

    // Assert
    expect(intent).toEqual({ id: "intent" });
    expect(createMock).toHaveBeenCalledTimes(2);
    expect(createMock.mock.calls[1][0].headers).toEqual({
      "idempotency-key": "key-1234567890abcd",
    });
  });

  it("gives up after one repeat", async () => {
    // Arrange
    createMock.mockRejectedValue(new TypeError("Failed to fetch"));

    // Act
    const pending = startPaymentIntent(
      SUBSCRIPTION_REQUEST,
      "key-1234567890abcd"
    );
    const outcome = expect(pending).rejects.toBeInstanceOf(TypeError);
    await vi.runAllTimersAsync();

    // Assert
    await outcome;
    expect(createMock).toHaveBeenCalledTimes(2);
  });

  it("does not repeat an answer the server gave, whatever it said", async () => {
    // Arrange
    createMock.mockRejectedValue(
      new ORPCError("CONFLICT", { data: { reason: "already_subscribed" } })
    );

    // Act
    const outcome = startPaymentIntent(
      SUBSCRIPTION_REQUEST,
      "key-1234567890abcd"
    );

    // Assert
    await expect(outcome).rejects.toBeInstanceOf(ORPCError);
    expect(createMock).toHaveBeenCalledOnce();
  });
});

describe("getRateLimitWaitMs", () => {
  it("waits as long as the server asks", () => {
    // Arrange
    const error = new ORPCError("TOO_MANY_REQUESTS", {
      data: { retryAfterSeconds: 7 },
    });

    // Act and Assert
    expect(getRateLimitWaitMs(error)).toBe(7000);
  });

  it("never waits less than a poll interval", () => {
    // Arrange
    const error = new ORPCError("TOO_MANY_REQUESTS", {
      data: { retryAfterSeconds: 0 },
    });

    // Act and Assert
    expect(getRateLimitWaitMs(error)).toBe(PAYMENT_POLL_INTERVAL_MS);
  });

  it("caps a very long wait", () => {
    // Arrange
    const error = new ORPCError("TOO_MANY_REQUESTS", {
      data: { retryAfterSeconds: 3600 },
    });

    // Act and Assert
    expect(getRateLimitWaitMs(error)).toBe(30_000);
  });

  it.each([
    ["no data", undefined],
    ["a negative number", { retryAfterSeconds: -5 }],
    ["a string", { retryAfterSeconds: "5" }],
  ])("uses a short default for %s", (_label, data) => {
    // Arrange
    const error = new ORPCError("TOO_MANY_REQUESTS", { data });

    // Act and Assert
    expect(getRateLimitWaitMs(error)).toBe(2000);
  });

  it("gives null for an error that is not a 429", () => {
    // Act and Assert
    expect(getRateLimitWaitMs(new ORPCError("NOT_FOUND"))).toBeNull();
    expect(getRateLimitWaitMs(new TypeError("offline"))).toBeNull();
  });
});
