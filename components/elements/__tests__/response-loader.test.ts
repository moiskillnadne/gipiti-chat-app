import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const Response = vi.hoisted(() => () => null);
const download = vi.hoisted(() => ({ shouldFail: false }));
const logError = vi.hoisted(() => vi.fn());

vi.mock("@/lib/client-logger", () => ({ clientLog: { error: logError } }));
vi.mock("@/components/elements/response", () => ({
  get Response() {
    if (download.shouldFail) {
      throw new Error("chunk failed");
    }
    return Response;
  },
}));

const importLoader = () => import("@/components/elements/response-loader");

/** Longer than every delay of the schedule together. */
const LONG_OUTAGE_MS = 120_000;

describe("the lazy message renderer", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    logError.mockReset();
    download.shouldFail = false;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps retrying at the last delay and hands the renderer over", async () => {
    const { subscribeResponse, RESPONSE_RETRY_DELAYS_MS } =
      await importLoader();
    const listener = vi.fn();
    download.shouldFail = true;

    subscribeResponse(listener);
    await vi.advanceTimersByTimeAsync(LONG_OUTAGE_MS);
    expect(listener).not.toHaveBeenCalled();

    download.shouldFail = false;
    await vi.advanceTimersByTimeAsync(RESPONSE_RETRY_DELAYS_MS.at(-1) ?? 0);

    expect(listener).toHaveBeenCalledExactlyOnceWith(Response);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("logs a failed download once, however often it fails", async () => {
    const { subscribeResponse, preloadResponse } = await importLoader();
    download.shouldFail = true;

    preloadResponse();
    subscribeResponse(vi.fn());
    await vi.advanceTimersByTimeAsync(LONG_OUTAGE_MS);

    expect(logError).toHaveBeenCalledOnce();
  });

  it("tells a waiting message when the renderer registers from elsewhere", async () => {
    const { subscribeResponse, registerResponse } = await importLoader();
    const listener = vi.fn();
    subscribeResponse(listener);

    registerResponse(Response);
    await Promise.resolve();

    expect(listener).toHaveBeenCalledExactlyOnceWith(Response);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops retrying when no message waits any more", async () => {
    const { subscribeResponse } = await importLoader();
    const listener = vi.fn();

    const stop = subscribeResponse(listener);
    stop();
    await vi.runAllTimersAsync();

    expect(listener).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
