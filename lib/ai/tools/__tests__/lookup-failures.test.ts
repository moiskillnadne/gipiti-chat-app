import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { extractUrl } from "@/lib/ai/tools/extract-url";
import { webSearch } from "@/lib/ai/tools/web-search";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { chargeUsage } from "@/server/modules/billing/balance";

vi.mock("server-only", () => ({}));
vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
}));
vi.mock("@/server/modules/billing/balance", () => ({ chargeUsage: vi.fn() }));

type Execute = (
  input: Record<string, unknown>,
  options: { abortSignal?: AbortSignal }
) => Promise<Record<string, unknown>>;

const context = { session: { user: { id: "user-1" } } as never, chatId: "c" };
const lookups = [
  [
    "webSearch",
    webSearch({ ...context, isEnabled: true }),
    { query: "news" },
    { error: "The search failed. Nothing was charged for it." },
  ],
  [
    "extractUrl",
    extractUrl(context),
    { urls: ["https://a.example"] },
    {
      error: "Reading the pages failed. Nothing was charged for it.",
      results: [],
    },
  ],
] as const;

const run = (
  lookup: unknown,
  input: Record<string, unknown>,
  abortSignal?: AbortSignal
) => (lookup as { execute: Execute }).execute(input, { abortSignal });

/** A provider that never answers; the request ends only by its signal. */
const hang = (): void => {
  vi.spyOn(globalThis, "fetch").mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        const signal = init?.signal as AbortSignal;
        signal.addEventListener("abort", () => reject(signal.reason));
      })
  );
};

describe.each(lookups)("%s when the provider fails", (...lookupCase) => {
  const [, lookup, input, failedOutput] = lookupCase;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("TAVILY_API_KEY", "test-key");
    vi.spyOn(console, "error").mockImplementation(() => {
      // The failure is logged on purpose.
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("gives up after its time limit, without charging", async () => {
    const limit = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    hang();

    const pending = run(lookup, input);
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    limit.abort(new DOMException("limit", "TimeoutError"));

    await expect(pending).resolves.toMatchObject({
      error: expect.stringContaining("failed"),
    });
    expect(chargeUsage).not.toHaveBeenCalled();
  });

  it("keeps the result when the charge fails, and reports the loss", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      Response.json({ query: "news", results: [], response_time: 1 })
    );
    vi.mocked(chargeUsage).mockRejectedValue(new Error("connection lost"));

    const output = await run(lookup, input);

    expect(output).not.toHaveProperty("error");
    expect(output).toHaveProperty("results");
    expect(chargeUsage).toHaveBeenCalledOnce();
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "chat-charge-failed",
        details: expect.objectContaining({ userId: "user-1", chatId: "c" }),
      })
    );
  });

  it("reports a used-up limit and answers as before", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response(null, { status: 432 })
    );

    const output = await run(lookup, input);

    expect(output).toEqual(failedOutput);
    expect(scheduleOpsAlert).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        key: "search-account-refused",
        details: { code: 432 },
      })
    );
    expect(chargeUsage).not.toHaveBeenCalled();
  });

  it("never gives the model the error's own text", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new Error('relation "Balance" does not exist')
    );

    const output = await run(lookup, input);

    expect(JSON.stringify(output)).not.toContain("Balance");
  });

  it("aborts the request of a stopped turn", async () => {
    const stop = new AbortController();
    hang();

    const pending = run(lookup, input, stop.signal);
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    stop.abort(new DOMException("user-stop", "AbortError"));

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(chargeUsage).not.toHaveBeenCalled();
    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });
});
