import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  loadTurnMemory,
  TURN_MEMORY_DEADLINE_MS,
} from "@/app/(chat)/api/chat/_lib/load-turn-memory";
import { loadAnswerMemory } from "@/server/modules/memory/load-answer-memory";

vi.mock("@/server/modules/memory/load-answer-memory", () => ({
  loadAnswerMemory: vi.fn(),
}));

const memory = {
  account: { records: "", count: 0 },
  project: { records: "", count: 0 },
  isRememberingOff: false,
  isSnapshotReused: false,
};

const load = (
  mode: "text" | "image" | "video" = "text",
  projectId: Promise<string | null> = Promise.resolve("project-1")
) => loadTurnMemory({ mode, userId: "user-1", chatId: "chat-1", projectId });

describe("loadTurnMemory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadAnswerMemory).mockResolvedValue(memory);
  });

  it("loads the memory of a text turn", async () => {
    await expect(load()).resolves.toBe(memory);

    expect(loadAnswerMemory).toHaveBeenCalledExactlyOnceWith({
      userId: "user-1",
      chatId: "chat-1",
      projectId: "project-1",
    });
  });

  it.each(["image", "video"] as const)(
    "neither reads nor gives memory to a %s turn",
    async (mode) => {
      await expect(load(mode)).resolves.toBeNull();

      expect(loadAnswerMemory).not.toHaveBeenCalled();
    }
  );

  it("gives none, without rejecting, when the project cannot be read", async () => {
    await expect(
      load("text", Promise.reject(new Error("database")))
    ).resolves.toBeNull();

    expect(loadAnswerMemory).not.toHaveBeenCalled();
  });

  it("gives none when the memory read never settles", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(vi.fn());
    vi.mocked(loadAnswerMemory).mockReturnValue(new Promise<never>(vi.fn()));

    try {
      const result = load();
      await vi.advanceTimersByTimeAsync(TURN_MEMORY_DEADLINE_MS);

      await expect(result).resolves.toBeNull();
      expect(warn).toHaveBeenCalledExactlyOnceWith("[memory] answer", {
        code: "deadline",
      });
    } finally {
      vi.useRealTimers();
      warn.mockRestore();
    }
  });
});
