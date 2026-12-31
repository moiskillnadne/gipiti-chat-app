import { afterAll, afterEach, describe, expect, it } from "vitest";

import { chatModels, isVisibleInUI } from "@/lib/ai/models";
import {
  deleteUsers,
  seedChat,
  seedMessage,
  seedUser,
} from "@/server/modules/chat/__integration__/seed-chat-data";
import { getChat } from "@/server/modules/chat/get-chat";
import { listChats } from "@/server/modules/chat/list-chats";
import { moveChat } from "@/server/modules/chat/move-chat";
import { seedProject } from "@/server/modules/projects/__integration__/seed-project-data";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const [PINNED, ANSWERED] = chatModels
  .filter((model) => isVisibleInUI(model.id))
  .map((model) => model.id);
const RETIRED = "a-model-that-is-gone";
const CREATED_AT = "2026-01-01 10:00:00";

const createdUserIds: string[] = [];

const seedTestUser = async (): Promise<string> => {
  const userId = await seedUser();
  createdUserIds.push(userId);

  return userId;
};

describe("a chat's model and its changes against a real database", () => {
  afterEach(async () => {
    await deleteUsers(createdUserIds.splice(0));
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("carries the model the next turn runs on, in the list and alone", async () => {
    // Arrange: stored; old with answers; retired; old with no answer.
    const userId = await seedTestUser();
    const seed = (modelId: string | null, day: number) =>
      seedChat({ userId, createdAt: `2026-01-0${day} 10:00:00`, modelId });
    const pinned = await seed(PINNED, 4);
    const old = await seed(null, 3);
    const retired = await seed(RETIRED, 2);
    const silent = await seed(null, 1);
    await seedMessage({
      chatId: old,
      createdAt: "2026-01-03 10:00:01",
      role: "assistant",
      modelId: PINNED,
    });
    await seedMessage({
      chatId: old,
      createdAt: "2026-01-03 10:00:02",
      role: "assistant",
      modelId: ANSWERED,
    });
    await seedMessage({
      chatId: retired,
      createdAt: "2026-01-02 10:00:01",
      role: "assistant",
      modelId: ANSWERED,
    });
    const expected = [
      [pinned, PINNED],
      [old, ANSWERED],
      [retired, null],
      [silent, null],
    ];

    // Act
    const page = await listChats({ userId, limit: 10, after: null });
    const single = await getChat({ userId, chatId: old });

    // Assert
    expect(page.chats.map((chat) => [chat.id, chat.modelId])).toEqual(expected);
    expect(single).toMatchObject({ chat: { modelId: ANSWERED } });
  });

  it("renames and moves together, or not at all", async () => {
    // Arrange
    const userId = await seedTestUser();
    const chatId = await seedChat({ userId, createdAt: CREATED_AT });
    const projectId = await seedProject({ userId });

    // Act
    const moved = await moveChat({ userId, chatId, projectId, title: "Both" });
    const renamed = await moveChat({ userId, chatId, title: "Only" });
    const refused = await moveChat({
      userId,
      chatId,
      projectId: "0b9c1d2e-3f4a-4b6c-8d7e-9f0a1b2c3d4e",
      title: "Never",
    });
    const stored = await getChat({ userId, chatId });
    const out = await moveChat({ userId, chatId, projectId: null });

    // Assert
    expect(moved).toMatchObject({
      hasChangedProject: true,
      chat: { title: "Both", projectId },
    });
    expect(renamed).toMatchObject({
      hasChangedProject: false,
      chat: { title: "Only", projectId },
    });
    expect(refused).toEqual({ status: "project_not_found" });
    expect(stored).toMatchObject({ chat: { title: "Only", projectId } });
    expect(out).toMatchObject({ chat: { title: "Only", projectId: null } });
  });

  it("does not rename another user's chat", async () => {
    const userId = await seedTestUser();
    const stranger = await seedTestUser();
    const chatId = await seedChat({ userId, createdAt: CREATED_AT });

    const result = await moveChat({ userId: stranger, chatId, title: "Mine" });

    expect(result).toEqual({ status: "chat_not_found" });
    expect(await getChat({ userId, chatId })).toMatchObject({
      chat: { title: "Chat" },
    });
  });
});
