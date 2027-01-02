import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { track } from "@/client/shared/analytics/analytics";
import { forgetMemoryFact } from "@/client/shared/api/forget-memory-fact";
import { api } from "@/client/shared/api/orpc-client";
import type { MemoryDto, MemoryFactDto } from "@/client/shared/api/types";
import { undoToast } from "@/components/memory/hooks/memory-stores";
import { useMemoryActions } from "@/components/memory/hooks/use-memory-actions";

// Every hook the actions call is mocked, so they run as a plain function.
const cacheWrites = vi.hoisted(() => vi.fn());
vi.mock("swr", () => ({ useSWRConfig: () => ({ mutate: cacheWrites }) }));
vi.mock("@/lib/i18n/translate", () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock("@/components/memory/hooks/use-describe-memory-error", () => ({
  useDescribeMemoryError: () => () => "error",
}));
vi.mock("@/components/memory/focus", () => ({
  FOCUS: { fact: (id: string) => id },
  fallbackFocus: vi.fn(),
  focusSoon: vi.fn(),
}));
vi.mock("@/components/toast", () => ({ toast: vi.fn() }));
vi.mock("@/client/shared/analytics/analytics", () => ({ track: vi.fn() }));
vi.mock("@/client/shared/api/forget-memory-fact", () => ({
  forgetMemoryFact: vi.fn(),
}));
vi.mock("@/client/shared/api/orpc-client", () => ({
  api: {
    memory: {
      update: vi.fn(),
      clearFacts: vi.fn(),
      facts: { create: vi.fn(), update: vi.fn() },
    },
  },
}));

const buildFact = (id: string, origin: string): MemoryFactDto => ({
  id,
  origin,
  text: "Old text",
  kind: "fact",
  sourceChat: null,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
});

// Ids are never reused: the store of forgotten facts lives as long as the tab.
const memory: MemoryDto = {
  isEnabled: true,
  limit: 40,
  items: ["chat", "user", "undone", "failed"].map((id) =>
    buildFact(id, id === "user" ? "user" : "chat")
  ),
};

describe("the analytics of memory actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(forgetMemoryFact).mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await undoToast.commit();
  });

  it.each([
    ["chat", "chat"],
    ["user", "user"],
  ])("counts a forgotten %s fact once deleted", async (factId, origin) => {
    useMemoryActions(null, memory, vi.fn()).forget(factId);
    expect(track).not.toHaveBeenCalled();

    await undoToast.commit();

    expect(track).toHaveBeenCalledExactlyOnceWith("memory_fact_forgotten", {
      scope: "account",
      origin,
    });
  });

  it("never counts an undone forget", async () => {
    useMemoryActions(null, memory, vi.fn()).forget("undone");

    undoToast.undo();
    await undoToast.commit();

    expect(track).not.toHaveBeenCalled();
  });

  it("does not count a delete that failed", async () => {
    vi.mocked(forgetMemoryFact).mockRejectedValue(new TypeError("offline"));
    useMemoryActions(null, memory, vi.fn()).forget("failed");

    await undoToast.commit();

    expect(track).not.toHaveBeenCalled();
  });

  it("counts a fact added by hand", async () => {
    await useMemoryActions("project-1", memory, vi.fn()).add("New fact");

    expect(track).toHaveBeenCalledExactlyOnceWith("memory_fact_added", {
      scope: "project",
    });
  });

  it("counts a move once, with the memory it left, and not its undo", async () => {
    vi.mocked(api.memory.facts.update).mockResolvedValue(memory.items[0]);

    await useMemoryActions(null, memory, vi.fn()).save(memory.items[0], {
      text: "Old text",
      projectId: "project-1",
    });
    undoToast.undo();

    expect(track).toHaveBeenCalledExactlyOnceWith("memory_fact_edited", {
      scope: "account",
      isMoved: true,
    });
  });

  it("does not count a save that changed nothing", async () => {
    await useMemoryActions(null, memory, vi.fn()).save(memory.items[0], {
      text: "Old text",
      projectId: null,
    });

    expect(track).not.toHaveBeenCalled();
  });

  it("counts clearing and switching", async () => {
    const actions = useMemoryActions(null, memory, vi.fn());

    await actions.clear();
    await actions.setEnabled(false);

    expect(vi.mocked(track).mock.calls).toEqual([
      ["memory_cleared", { scope: "account" }],
      ["memory_switched", { scope: "account", isEnabled: false }],
    ]);
  });

  it("does not count an add that failed", async () => {
    vi.mocked(api.memory.facts.create).mockRejectedValue(new TypeError("off"));

    await expect(
      useMemoryActions(null, memory, vi.fn()).add("New fact")
    ).rejects.toThrow("off");

    expect(track).not.toHaveBeenCalled();
  });

  it("does not count a save that failed", async () => {
    vi.mocked(api.memory.facts.update).mockRejectedValue(new TypeError("off"));

    await expect(
      useMemoryActions(null, memory, vi.fn()).save(memory.items[0], {
        text: "New text",
        projectId: null,
      })
    ).rejects.toThrow("off");

    expect(track).not.toHaveBeenCalled();
  });

  it("does not count a clear that failed", async () => {
    vi.mocked(api.memory.clearFacts).mockRejectedValue(new TypeError("off"));

    await expect(
      useMemoryActions(null, memory, vi.fn()).clear()
    ).rejects.toThrow("off");

    expect(track).not.toHaveBeenCalled();
  });

  it("does not count a switch that failed", async () => {
    vi.mocked(api.memory.update).mockRejectedValue(new TypeError("offline"));

    await useMemoryActions(null, memory, vi.fn()).setEnabled(true);

    expect(track).not.toHaveBeenCalled();
  });

  it("writes the search setting for the account, also from a project", async () => {
    await useMemoryActions("project-1", memory, vi.fn()).setChatSearchEnabled(
      false
    );

    expect(api.memory.update).toHaveBeenCalledExactlyOnceWith({
      query: {},
      body: { isChatSearchEnabled: false },
    });
  });

  it("reads the memory again only after the last of two switches", async () => {
    vi.mocked(api.memory.update).mockResolvedValue(memory);
    const onChanged = vi.fn();
    const actions = useMemoryActions(null, memory, onChanged);

    await Promise.all([
      actions.setEnabled(false),
      actions.setChatSearchEnabled(false),
    ]);

    expect(api.memory.update).toHaveBeenCalledTimes(2);
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it("puts the search setting back after a failure, and only it", async () => {
    vi.mocked(api.memory.update).mockRejectedValue(new TypeError("offline"));

    await useMemoryActions(null, memory, vi.fn()).setChatSearchEnabled(false);

    const shown = cacheWrites.mock.calls.reduce<MemoryDto>(
      (current, [, change]) =>
        typeof change === "function" ? change(current) : current,
      { ...memory, isEnabled: false, isChatSearchEnabled: true }
    );
    expect(shown.isChatSearchEnabled).toBe(true);
    expect(shown.isEnabled).toBe(false);
    expect(
      cacheWrites.mock.calls.filter(
        ([, change]) => typeof change === "function"
      )
    ).toHaveLength(2);
  });
});
