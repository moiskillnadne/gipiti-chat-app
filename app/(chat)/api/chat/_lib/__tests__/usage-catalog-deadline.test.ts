import { fetchModels } from "tokenlens/fetch";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CATALOG_FETCH_TIMEOUT_MS,
  getTokenlensCatalog,
} from "@/app/(chat)/api/chat/_lib/usage";

vi.mock("tokenlens/fetch", () => ({ fetchModels: vi.fn() }));

describe("getTokenlensCatalog when models.dev does not answer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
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
});
