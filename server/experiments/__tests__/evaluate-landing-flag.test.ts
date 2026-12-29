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
    const first = await evaluate("a");
    await vi.advanceTimersByTimeAsync(10_000);
    const answers = [first, await evaluate("b")];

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

  it("answers `failed` without asking for 10 s after a failure", async () => {
    // Arrange
    run.mockReturnValueOnce(
      new Promise(() => {
        // Never answers.
      })
    );
    run.mockResolvedValue(true);
    const evaluate = await loadEvaluate();
    const first = evaluate("a");
    await vi.advanceTimersByTimeAsync(1000);
    await first;

    // Act: no timer has to move for the answer.
    await vi.advanceTimersByTimeAsync(9999);
    const during = await evaluate("b");
    await vi.advanceTimersByTimeAsync(1);
    const after = await evaluate("c");

    // Assert
    expect([during, after]).toEqual(["failed", "new"]);
    expect(run).toHaveBeenCalledTimes(2);
  });
});
