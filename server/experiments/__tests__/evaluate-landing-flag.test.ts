import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const run = vi.fn();
vi.mock("@/server/flags", () => ({ isNewLandingEnabled: { run } }));

const loadEvaluate = async () =>
  (await import("@/server/experiments/evaluate-landing-flag"))
    .evaluateLandingFlag;

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  vi.restoreAllMocks();
  run.mockReset();
  vi.spyOn(console, "error").mockReturnValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("evaluateLandingFlag", () => {
  it("asks the flag for this browser", async () => {
    // Arrange
    run.mockResolvedValue(true);
    const evaluate = await loadEvaluate();

    // Act
    const outcome = await evaluate("visitor-1");

    // Assert
    expect(outcome).toBe("new");
    expect(run).toHaveBeenCalledWith({
      identify: { visitor: { id: "visitor-1" } },
    });
  });

  it("answers `old` when the flag is off", async () => {
    // Arrange
    run.mockResolvedValue(false);
    const evaluate = await loadEvaluate();

    // Act / Assert
    await expect(evaluate("a")).resolves.toBe("old");
    expect(console.error).not.toHaveBeenCalled();
  });

  it("answers `failed` on an error, and logs only once", async () => {
    // Arrange
    run.mockRejectedValue(new Error("no SDK key"));
    const evaluate = await loadEvaluate();

    // Act
    const answers = [await evaluate("a"), await evaluate("b")];

    // Assert
    expect(answers).toEqual(["failed", "failed"]);
    expect(console.error).toHaveBeenCalledOnce();
  });

  it("does not wait more than 1000 ms", async () => {
    // Arrange
    run.mockReturnValue(
      new Promise(() => {
        // Never answers.
      })
    );
    const evaluate = await loadEvaluate();

    // Act
    const answer = evaluate("a");
    await vi.advanceTimersByTimeAsync(1000);

    // Assert
    await expect(answer).resolves.toBe("failed");
    expect(console.error).toHaveBeenCalledOnce();
  });
});
