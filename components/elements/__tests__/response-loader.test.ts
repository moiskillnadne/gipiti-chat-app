import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const Response = vi.hoisted(() => () => null);
const download = vi.hoisted(() => ({ shouldFail: false }));

vi.mock("@/components/elements/response", () => ({
  get Response() {
    if (download.shouldFail) {
      throw new Error("chunk failed");
    }
    return Response;
  },
}));

const importLoader = () => import("@/components/elements/response-loader");

describe("the lazy message renderer", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    download.shouldFail = false;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("hands over the renderer after a failed download is retried", async () => {
    const { retryLoadResponse, RESPONSE_RETRY_DELAYS_MS } =
      await importLoader();
    const onLoaded = vi.fn();
    download.shouldFail = true;

    retryLoadResponse(onLoaded);
    await vi.advanceTimersByTimeAsync(RESPONSE_RETRY_DELAYS_MS[0]);
    expect(onLoaded).not.toHaveBeenCalled();

    download.shouldFail = false;
    await vi.advanceTimersByTimeAsync(RESPONSE_RETRY_DELAYS_MS[1]);

    expect(onLoaded).toHaveBeenCalledWith(Response);
  });

  it("gives up after the last delay", async () => {
    const { retryLoadResponse, getLoadedResponse } = await importLoader();
    download.shouldFail = true;

    retryLoadResponse(vi.fn());
    await vi.runAllTimersAsync();

    expect(vi.getTimerCount()).toBe(0);
    expect(getLoadedResponse()).toBeNull();
  });

  it("stops retrying when the message is gone", async () => {
    const { retryLoadResponse } = await importLoader();
    const onLoaded = vi.fn();

    const stop = retryLoadResponse(onLoaded);
    stop();
    await vi.runAllTimersAsync();

    expect(onLoaded).not.toHaveBeenCalled();
  });
});
