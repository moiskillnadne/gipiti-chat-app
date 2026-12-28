import { afterEach, describe, expect, it, vi } from "vitest";

import {
  fetchWithDeadline,
  OutboundTimeoutError,
} from "@/server/http/fetch-with-deadline";

const rejectOnAbort = (signal: AbortSignal): Promise<never> =>
  new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
  });

const call = (signal?: AbortSignal, timeoutMs = 20) =>
  fetchWithDeadline({
    url: "https://service.test/call",
    operation: "service call",
    timeoutMs,
    signal,
    read: (response) => response.text(),
  });

describe("fetchWithDeadline", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns what read makes of an answer that came in time", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"));

    await expect(call()).resolves.toBe("ok");
  });

  it("throws OutboundTimeoutError when no headers come", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) =>
      rejectOnAbort(init?.signal as AbortSignal)
    );

    await expect(call()).rejects.toBeInstanceOf(OutboundTimeoutError);
  });

  it("covers a body that never ends", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => {
      const signal = init?.signal as AbortSignal;
      const response = new Response();
      vi.spyOn(response, "text").mockReturnValue(rejectOnAbort(signal));
      return Promise.resolve(response);
    });

    await expect(call()).rejects.toBeInstanceOf(OutboundTimeoutError);
  });

  it("rethrows the caller's abort, which is not a timeout", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) =>
      rejectOnAbort(init?.signal as AbortSignal)
    );
    const controller = new AbortController();

    const pending = call(controller.signal, 10_000);
    controller.abort(new DOMException("stop", "AbortError"));

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
