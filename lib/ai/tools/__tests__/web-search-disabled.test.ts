import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SearchGate } from "@/lib/ai/tools/search-gate";
import { webSearch } from "@/lib/ai/tools/web-search";
import { searchWithTavily } from "@/lib/search/tavily-client";
import { chargeUsage } from "@/server/modules/billing/balance";

vi.mock("@/lib/search/tavily-client", () => ({
  formatSearchResultsForLLM: vi.fn(),
  searchWithTavily: vi.fn(),
}));
vi.mock("@/server/modules/billing/balance", () => ({ chargeUsage: vi.fn() }));

type Execute = (
  input: Record<string, unknown>,
  options: { toolCallId: string; messages: [] }
) => Promise<Record<string, unknown>>;

const context = { session: { user: { id: "user-1" } } as never, chatId: "c" };

const allowingGate = () => ({
  reserveSearch: vi.fn<SearchGate["reserveSearch"]>(async () => ({
    isAllowed: true,
    settle: vi.fn(),
  })),
});

const search = (isEnabled: boolean, gate: SearchGate) =>
  (
    webSearch({ ...context, gate, isEnabled }) as unknown as {
      execute: Execute;
    }
  ).execute({ query: "weather" }, { toolCallId: "call-1", messages: [] });

describe("webSearch and the user's search toggle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not ask the budget, search or charge while off", async () => {
    // Arrange
    const gate = allowingGate();

    // Act
    const output = await search(false, gate);

    // Assert
    expect(output).toMatchObject({ refusalReason: "disabled" });
    expect(output.error).toContain("turned web search off");
    expect(gate.reserveSearch).not.toHaveBeenCalled();
    expect(searchWithTavily).not.toHaveBeenCalled();
    expect(chargeUsage).not.toHaveBeenCalled();
  });

  it("searches and charges while on", async () => {
    // Arrange
    const gate = allowingGate();
    vi.mocked(searchWithTavily).mockResolvedValueOnce({
      query: "weather",
      results: [],
    } as never);

    // Act
    const output = await search(true, gate);

    // Assert
    expect(output).toMatchObject({ query: "weather" });
    expect(gate.reserveSearch).toHaveBeenCalledOnce();
    expect(searchWithTavily).toHaveBeenCalledOnce();
    expect(chargeUsage).toHaveBeenCalledOnce();
  });
});
