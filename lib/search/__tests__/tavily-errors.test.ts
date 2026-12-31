import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SearchKeyMissingError,
  SearchTransportError,
} from "@/lib/search/search-types";
import {
  extractUrlWithTavily,
  searchWithTavily,
} from "@/lib/search/tavily-client";
import { OutboundTimeoutError } from "@/server/http/fetch-with-deadline";

const calls = [
  [
    "searchWithTavily",
    (signal?: AbortSignal) => searchWithTavily({ query: "news" }, signal),
  ],
  [
    "extractUrlWithTavily",
    (signal?: AbortSignal) =>
      extractUrlWithTavily({ urls: ["https://a.example"] }, signal),
  ],
] as const;

/**
 * Headers arrive, the body never does: reading it ends only by the request's
 * signal. `reading` resolves when the client starts to read.
 */
const stubHangingBody = (): { reading: Promise<void> } => {
  const { promise: reading, resolve } = Promise.withResolvers<void>();
  vi.spyOn(globalThis, "fetch").mockImplementation((_url, init) => {
    const signal = init?.signal as AbortSignal;
    const body = new ReadableStream<Uint8Array>(
      {
        pull: (controller) => {
          signal.addEventListener("abort", () =>
            controller.error(signal.reason)
          );
          resolve();
        },
      },
      { highWaterMark: 0 }
    );
    return Promise.resolve(new Response(body));
  });
  return { reading };
};

describe.each(calls)("%s throws", (_name, call) => {
  beforeEach(() => {
    vi.stubEnv("TAVILY_API_KEY", "test-key");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each([
    ["network", () => Promise.reject<Response>(new TypeError("fetch failed"))],
    [
      "unusable_answer",
      () => Promise.resolve(new Response("<html></html>", { status: 200 })),
    ],
  ])("a transport error of kind %s", async (kind, respond) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(respond);

    const failure = call();

    await expect(failure).rejects.toBeInstanceOf(SearchTransportError);
    await expect(failure).rejects.toMatchObject({ kind });
  });

  it("a timeout when the deadline passes while the body is read", async () => {
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(deadline.signal);
    const { reading } = stubHangingBody();

    const failure = call();
    await reading;
    deadline.abort(new DOMException("limit", "TimeoutError"));

    await expect(failure).rejects.toBeInstanceOf(OutboundTimeoutError);
  });

  it("the caller's own error when stopped while the body is read", async () => {
    const stop = new AbortController();
    const reason = new DOMException("user-stop", "AbortError");
    const { reading } = stubHangingBody();

    const failure = call(stop.signal);
    await reading;
    stop.abort(reason);

    await expect(failure).rejects.toBe(reason);
  });

  it("a missing key error, without a request", async () => {
    vi.stubEnv("TAVILY_API_KEY", "");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await expect(call()).rejects.toBeInstanceOf(SearchKeyMissingError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
