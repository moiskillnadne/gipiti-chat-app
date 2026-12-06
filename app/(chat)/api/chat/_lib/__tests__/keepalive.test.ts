import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KEEPALIVE_INTERVAL_MS,
  startKeepAlive,
  startTurnKeepAlive,
} from "../keepalive";

describe("startKeepAlive", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("writes a part with the server time every 15 seconds", () => {
    // Arrange
    const write = vi.fn();
    startKeepAlive({ write, now: () => 1234 });

    // Act
    vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS - 1);
    expect(write).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS);

    // Assert
    expect(KEEPALIVE_INTERVAL_MS).toBe(15_000);
    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenCalledWith(1234);
  });

  it("writes nothing after stop, and stop can be called twice", () => {
    // Arrange
    const write = vi.fn();
    const keepAlive = startKeepAlive({ write });
    vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS);

    // Act
    keepAlive.stop();
    keepAlive.stop();
    vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS * 5);

    // Assert
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("does not keep the process alive (the timer is unref'ed)", () => {
    // Arrange
    const unrefSpy = vi.spyOn(globalThis, "setInterval");

    // Act
    const keepAlive = startKeepAlive({ write: vi.fn() });
    const timer = unrefSpy.mock.results[0]?.value as { hasRef?: () => boolean };

    // Assert
    expect(timer.hasRef?.()).toBe(false);
    keepAlive.stop();
  });

  it("survives a write into a closed stream and keeps ticking", () => {
    // Arrange
    const write = vi.fn(() => {
      throw new Error("closed");
    });
    startKeepAlive({ write });

    // Act
    vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS * 2);

    // Assert
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("clears itself after maxLifetimeMs", () => {
    // Arrange
    const write = vi.fn();
    startKeepAlive({ write, maxLifetimeMs: KEEPALIVE_INTERVAL_MS * 2 + 1 });

    // Act
    vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS * 10);

    // Assert
    expect(write).toHaveBeenCalledTimes(2);
  });
});

describe("startTurnKeepAlive", () => {
  const LIFETIME_MS = 800_000;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(["text", "image"] as const)("%s ticks until stop", (mode) => {
    const writer = { write: vi.fn() };
    const keepAlive = startTurnKeepAlive({
      mode,
      writer,
      maxLifetimeMs: LIFETIME_MS,
    });

    vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS * 2);
    keepAlive.stop();
    vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS * 3);

    expect(writer.write).toHaveBeenCalledTimes(2);
    expect(writer.write).toHaveBeenCalledWith({
      type: "data-keepalive",
      data: expect.any(Number),
      transient: true,
    });
  });

  it("never writes for a video turn (it has its own keep-alive)", () => {
    const writer = { write: vi.fn() };
    const keepAlive = startTurnKeepAlive({
      mode: "video",
      writer,
      maxLifetimeMs: LIFETIME_MS,
    });

    vi.advanceTimersByTime(KEEPALIVE_INTERVAL_MS * 3);
    keepAlive.stop();

    expect(writer.write).not.toHaveBeenCalled();
  });

  it("a second stop is harmless", () => {
    const keepAlive = startTurnKeepAlive({
      mode: "text",
      writer: { write: vi.fn() },
      maxLifetimeMs: LIFETIME_MS,
    });

    expect(() => {
      keepAlive.stop();
      keepAlive.stop();
    }).not.toThrow();
  });
});
