import { beforeEach, describe, expect, it, vi } from "vitest";

import { extractUrl } from "@/lib/ai/tools/extract-url";
import type { SearchGate } from "@/lib/ai/tools/search-gate";
import { webSearch } from "@/lib/ai/tools/web-search";
import { readPages } from "@/server/integrations/web-search/read-pages";
import { searchWeb } from "@/server/integrations/web-search/search-web";
import { chargeUsage } from "@/server/modules/billing/balance";

vi.mock("@/server/integrations/web-search/search-web", () => ({
  searchWeb: vi.fn(),
}));
vi.mock("@/server/integrations/web-search/read-pages", () => ({
  readPages: vi.fn(),
}));
vi.mock("@/server/modules/billing/balance", () => ({ chargeUsage: vi.fn() }));

type Execute = (
  input: Record<string, unknown>,
  options: { toolCallId: string; messages: [] }
) => Promise<Record<string, unknown>>;

const OPTIONS = { toolCallId: "call-1", messages: [] as [] };
const URLS = ["https://a.example", "https://b.example"];
const context = { session: { user: { id: "user-1" } } as never, chatId: "c" };

const refusingGate = () => ({
  reserveSearch: vi.fn<SearchGate["reserveSearch"]>(async () => ({
    isAllowed: false,
  })),
});

const run = (lookup: unknown, input: Record<string, unknown>) =>
  (lookup as { execute: Execute }).execute(input, OPTIONS);

describe("a lookup the gate refuses", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not search or charge", async () => {
    const gate = refusingGate();

    const output = await run(webSearch({ ...context, gate, isEnabled: true }), {
      query: "weather",
    });

    expect(output).toMatchObject({ refusalReason: "balance" });
    expect(output.error).toContain("/account");
    expect(gate.reserveSearch).toHaveBeenCalledExactlyOnceWith({
      feeUsd: 0.0055,
      resultTokens: 2500,
    });
    expect(searchWeb).not.toHaveBeenCalled();
    expect(chargeUsage).not.toHaveBeenCalled();
  });

  it("does not read pages or charge", async () => {
    const gate = refusingGate();

    const output = await run(extractUrl({ ...context, gate }), {
      urls: URLS,
      maxContentLength: 3000,
    });

    expect(output).toMatchObject({ refusalReason: "balance", results: [] });
    expect(gate.reserveSearch).toHaveBeenCalledExactlyOnceWith({
      feeUsd: 0.011,
      resultTokens: 2000,
    });
    expect(readPages).not.toHaveBeenCalled();
    expect(chargeUsage).not.toHaveBeenCalled();
  });
});

describe("a lookup the gate allows", () => {
  const allowingGate = () => {
    const settle = vi.fn<(isSuccessful: boolean) => void>();
    const reserveSearch = vi.fn<SearchGate["reserveSearch"]>(async () => ({
      isAllowed: true,
      settle,
    }));
    return { gate: { reserveSearch }, settle };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(vi.fn());
  });

  it("expects results in proportion to the number asked for", async () => {
    const { gate } = allowingGate();
    vi.mocked(searchWeb).mockRejectedValueOnce(new Error("down"));

    await run(webSearch({ ...context, gate, isEnabled: true }), {
      query: "weather",
      maxResults: 10,
    });

    expect(gate.reserveSearch).toHaveBeenCalledExactlyOnceWith({
      feeUsd: 0.0055,
      resultTokens: 5000,
    });
  });

  it("is settled as successful once it has results", async () => {
    const { gate, settle } = allowingGate();
    vi.mocked(searchWeb).mockResolvedValueOnce({
      response: { query: "weather", results: [] },
      costUsd: 0.0048,
    } as never);

    await run(webSearch({ ...context, gate, isEnabled: true }), {
      query: "weather",
    });

    expect(settle).toHaveBeenCalledExactlyOnceWith(true);
  });

  it.each([
    ["search", webSearch, { query: "weather" }],
    ["page read", extractUrl, { urls: URLS }],
  ])("settles a failed %s as failed", async (_name, factory, input) => {
    const { gate, settle } = allowingGate();
    vi.mocked(searchWeb).mockRejectedValueOnce(new Error("down"));
    vi.mocked(readPages).mockRejectedValueOnce(new Error("down"));

    await run(factory({ ...context, gate, isEnabled: true }), input);

    expect(settle).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each([
    ["failed when no page was read", [], false],
    ["successful when some pages were read", [0.005], true],
  ])("settles a page read as %s", async (_case, costsUsd, isSuccessful) => {
    const { gate, settle } = allowingGate();
    // A case above leaves an unused one-time rejection behind.
    vi.mocked(readPages).mockReset();
    vi.mocked(readPages).mockResolvedValueOnce({
      response: {
        results: [],
        responseTime: 1,
        successCount: costsUsd.length,
        failedCount: URLS.length - costsUsd.length,
      },
      costsUsd,
    });

    await run(extractUrl({ ...context, gate }), { urls: URLS });

    expect(settle).toHaveBeenCalledExactlyOnceWith(isSuccessful);
  });
});
