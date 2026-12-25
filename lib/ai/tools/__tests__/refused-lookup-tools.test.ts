import { beforeEach, describe, expect, it, vi } from "vitest";

import { extractUrl } from "@/lib/ai/tools/extract-url";
import type { SearchGate } from "@/lib/ai/tools/search-gate";
import { webSearch } from "@/lib/ai/tools/web-search";
import {
  extractUrlWithTavily,
  searchWithTavily,
} from "@/lib/search/tavily-client";
import { chargeUsage } from "@/server/modules/billing/balance";

vi.mock("@/lib/search/tavily-client", () => ({
  extractUrlWithTavily: vi.fn(),
  formatExtractedContentForLLM: vi.fn(),
  formatSearchResultsForLLM: vi.fn(),
  searchWithTavily: vi.fn(),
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
    expect(output.error).toContain("/subscription");
    expect(gate.reserveSearch).toHaveBeenCalledExactlyOnceWith({
      feeUsd: 0.005,
      resultTokens: 5000,
    });
    expect(searchWithTavily).not.toHaveBeenCalled();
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
      feeUsd: 0.005,
      resultTokens: 4000,
    });
    expect(extractUrlWithTavily).not.toHaveBeenCalled();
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
    vi.mocked(searchWithTavily).mockRejectedValueOnce(new Error("down"));

    await run(webSearch({ ...context, gate, isEnabled: true }), {
      query: "weather",
      maxResults: 10,
    });

    expect(gate.reserveSearch).toHaveBeenCalledExactlyOnceWith({
      feeUsd: 0.005,
      resultTokens: 10_000,
    });
  });

  it("is settled as successful once it has results", async () => {
    const { gate, settle } = allowingGate();
    vi.mocked(searchWithTavily).mockResolvedValueOnce({
      query: "weather",
      results: [],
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
    vi.mocked(searchWithTavily).mockRejectedValueOnce(new Error("down"));
    vi.mocked(extractUrlWithTavily).mockRejectedValueOnce(new Error("down"));

    await run(factory({ ...context, gate, isEnabled: true }), input);

    expect(settle).toHaveBeenCalledExactlyOnceWith(false);
  });
});
