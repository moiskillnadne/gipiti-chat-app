import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { chat } from "@/server/db/schema";
import {
  deleteUsers,
  seedUser,
} from "@/server/modules/chat/__integration__/seed-chat-data";
import { saveChat } from "@/server/modules/chat/queries/save-chat";
import { saveMessages } from "@/server/modules/chat/queries/save-messages";
import { seedProject } from "@/server/modules/projects/__integration__/seed-project-data";
import { deleteProject } from "@/server/modules/projects/queries/delete-project";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const MODEL_ID = "gpt-6-luna";
const EARLIER = "2099-12-20T10:00:00.000Z";
const LATER = "2099-12-21T10:00:00.000Z";

const createdUserIds: string[] = [];

const seedTestUser = async (): Promise<string> => {
  const userId = await seedUser();
  createdUserIds.push(userId);

  return userId;
};

const createChat = async ({
  userId,
  projectId,
}: {
  userId: string;
  projectId?: string;
}): Promise<string> => {
  const chatId = randomUUID();
  await saveChat({
    id: chatId,
    userId,
    title: "Chat",
    modelId: MODEL_ID,
    projectId,
  });

  return chatId;
};

const saveMessageAt = async (
  chatId: string,
  createdAt: string
): Promise<void> => {
  await saveMessages({
    messages: [
      {
        id: randomUUID(),
        chatId,
        role: "user",
        parts: [],
        attachments: [],
        createdAt: new Date(createdAt),
        modelId: null,
      },
    ],
  });
};

type StoredBinding = {
  projectId: string | null;
  lastMessageAt: string | null;
};

const readBinding = async (chatId: string): Promise<StoredBinding> => {
  const [row] = await db
    .select({
      projectId: chat.projectId,
      lastMessageAt: sql<string | null>`${chat.lastMessageAt}::text`,
    })
    .from(chat)
    .where(eq(chat.id, chatId));

  return row;
};

describe("the project of a chat against a real database", () => {
  beforeEach(() => {
    createdUserIds.length = 0;
  });

  afterEach(async () => {
    await deleteUsers(createdUserIds);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("keeps the chats of a deleted project, without a project", async () => {
    // Arrange
    const userId = await seedTestUser();
    const projectId = await seedProject({ userId });
    const chatId = await createChat({ userId, projectId });

    // Act
    await deleteProject({ id: projectId, userId });

    // Assert
    expect(await readBinding(chatId)).toMatchObject({ projectId: null });
  });

  it("saves a chat without a project that does not exist", async () => {
    // Arrange
    const userId = await seedTestUser();

    // Act
    const chatId = await createChat({ userId, projectId: randomUUID() });

    // Assert
    expect(await readBinding(chatId)).toMatchObject({ projectId: null });
  });

  it("gives a new chat of a project the time it was created", async () => {
    // Arrange
    const userId = await seedTestUser();
    const projectId = await seedProject({ userId });

    // Act
    const chatId = await createChat({ userId, projectId });

    // Assert
    const [row] = await db
      .select({
        createdAt: chat.createdAt,
        lastMessageAt: chat.lastMessageAt,
      })
      .from(chat)
      .where(eq(chat.id, chatId));
    expect(row.lastMessageAt).toEqual(row.createdAt);
  });

  it("moves the last message time forward and never back", async () => {
    // Arrange
    const userId = await seedTestUser();
    const projectId = await seedProject({ userId });
    const chatId = await createChat({ userId, projectId });

    // Act and assert
    await saveMessageAt(chatId, EARLIER);
    expect((await readBinding(chatId)).lastMessageAt).toBe(
      "2099-12-20 10:00:00"
    );

    await saveMessageAt(chatId, LATER);
    expect((await readBinding(chatId)).lastMessageAt).toBe(
      "2099-12-21 10:00:00"
    );

    await saveMessageAt(chatId, EARLIER);
    expect((await readBinding(chatId)).lastMessageAt).toBe(
      "2099-12-21 10:00:00"
    );
  });

  it("leaves the last message time of a chat without a project empty", async () => {
    // Arrange
    const userId = await seedTestUser();
    const chatId = await createChat({ userId });

    // Act
    await saveMessageAt(chatId, LATER);

    // Assert
    expect(await readBinding(chatId)).toEqual({
      projectId: null,
      lastMessageAt: null,
    });
  });
});
