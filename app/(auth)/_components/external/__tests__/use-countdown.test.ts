import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useCountdown } from "@/app/(auth)/_components/external/use-countdown";

import { renderHook } from "./hook-harness";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  ...(await import("./hook-harness")).reactHooks,
}));

describe("useCountdown", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts down to zero and stops", () => {
    // Arrange
    const { result } = renderHook(() => useCountdown(3));

    // Act and assert
    vi.advanceTimersByTime(1000);
    expect(result.current[0]).toBe(2);
    vi.advanceTimersByTime(10_000);
    expect(result.current[0]).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts again when told to", () => {
    // Arrange
    const { result } = renderHook(() => useCountdown(0));

    // Act
    result.current[1](60);
    vi.advanceTimersByTime(18_000);

    // Assert
    expect(result.current[0]).toBe(42);
  });
});
