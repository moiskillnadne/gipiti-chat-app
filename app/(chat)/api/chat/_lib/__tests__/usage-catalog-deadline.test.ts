import { fetchModels } from "tokenlens/fetch";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CATALOG_FETCH_TIMEOUT_MS,
  CATALOG_RETRY_AFTER_MS,
  getTokenlensCatalog,
} from "@/app/(chat)/api/chat/_lib/usage";

vi.mock("tokenlens/fetch", () => ({ fetchModels: vi.fn() }));

describe("getTokenlensCatalog when models.dev does not answer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("gives up after its time limit and goes on without a catalog", async () => {
    // Arrange
    const limit = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(limit.signal);
    vi.spyOn(console, "warn").mockImplementation(() => {
      // Logged on purpose.
    });
    vi.mocked(fetchModels).mockImplementation(
      ((options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener("abort", () =>
            reject(options.signal.reason)
          );
        })) as never
    );

    // Act
    const pending = getTokenlensCatalog();
    limit.abort(new DOMException("limit", "TimeoutError"));

    // Assert
    await expect(pending).resolves.toBeUndefined();
    expect(timeout).toHaveBeenCalledWith(CATALOG_FETCH_TIMEOUT_MS);
  });

  it("does not ask again for five minutes after a failure", async () => {
    // Arrange: the failure of the test above, or a new one.
    vi.spyOn(console, "warn").mockImplementation(() => {
      // Logged on purpose.
    });
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + CATALOG_RETRY_AFTER_MS);
    vi.mocked(fetchModels).mockReset().mockRejectedValue(new Error("down"));
    await getTokenlensCatalog();

    // Act
    vi.setSystemTime(Date.now() + CATALOG_RETRY_AFTER_MS - 1);
    await getTokenlensCatalog();
    const callsWithin = vi.mocked(fetchModels).mock.calls.length;
    vi.setSystemTime(Date.now() + 1);
    await getTokenlensCatalog();

    // Assert
    expect(callsWithin).toBe(1);
    expect(fetchModels).toHaveBeenCalledTimes(2);
  });
});
