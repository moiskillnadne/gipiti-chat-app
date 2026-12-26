import { beforeEach, describe, expect, it, vi } from "vitest";

import { memoryOfChat } from "@/server/modules/memory/memory-of-chat";
import { upsertDueChat } from "@/server/modules/memory/queries/chat-memory-states";
import { ensureMemory } from "@/server/modules/memory/queries/memories";
import { scheduleMessagePass } from "@/server/modules/memory/schedule-pass";

vi.mock("@/server/db/connection", () => ({ db: {} }));
vi.mock("@/server/modules/memory/queries/chat-memory-states", () => ({
  upsertDueChat: vi.fn(),
}));
vi.mock("@/server/modules/memory/queries/memories", () => ({
  ensureMemory: vi.fn(),
}));

const isEnabledForUser = vi.fn<(userId: string) => Promise<boolean>>();
const messageAt = new Date("2026-12-26T12:00:00Z");

const schedule = (projectId: string | null) =>
  scheduleMessagePass(
    { userId: "user-1", chatId: "chat-1", projectId, messageAt },
    { isEnabledForUser }
  );

describe("scheduling a memory pass", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: messageAt });
    isEnabledForUser.mockResolvedValue(true);
    vi.mocked(ensureMemory).mockResolvedValue({
      id: "memory-1",
      isEnabled: true,
    } as Awaited<ReturnType<typeof ensureMemory>>);
  });

  it("maps only a chat of a project to a memory", () => {
    expect(memoryOfChat({ userId: "u", projectId: null })).toBeNull();
    expect(memoryOfChat({ userId: "u", projectId: "p" })).toEqual({
      userId: "u",
      projectId: "p",
    });
  });

  it("sets the chat due in 30 minutes, reading from this message", async () => {
    await schedule("project-1");

    expect(upsertDueChat).toHaveBeenCalledExactlyOnceWith({
      chatId: "chat-1",
      memoryId: "memory-1",
      readFrom: messageAt,
      dueAt: new Date("2026-12-26T12:30:00Z"),
    });
  });

  it("touches nothing for a chat outside a project", async () => {
    await schedule(null);

    expect(isEnabledForUser).not.toHaveBeenCalled();
    expect(ensureMemory).not.toHaveBeenCalled();
  });

  it("makes no rows while the flag is off", async () => {
    isEnabledForUser.mockResolvedValue(false);

    await schedule("project-1");

    expect(ensureMemory).not.toHaveBeenCalled();
    expect(upsertDueChat).not.toHaveBeenCalled();
  });

  it("schedules nothing while the memory is off", async () => {
    vi.mocked(ensureMemory).mockResolvedValue({
      id: "memory-1",
      isEnabled: false,
    } as Awaited<ReturnType<typeof ensureMemory>>);

    await schedule("project-1");

    expect(upsertDueChat).not.toHaveBeenCalled();
  });
});
