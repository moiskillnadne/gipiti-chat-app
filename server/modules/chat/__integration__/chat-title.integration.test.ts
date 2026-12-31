import { eq } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { chat } from "@/server/db/schema";
import {
  deleteUsers,
  seedChat,
  seedUser,
} from "@/server/modules/chat/__integration__/seed-chat-data";
import { updateChatTitle } from "@/server/modules/chat/queries/update-chat-title";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const PLACEHOLDER = "How do I cook rice";
const GENERATED = "Cooking rice";
const createdUserIds: string[] = [];

const seedTitledChat = async (title: string): Promise<string> => {
  const userId = await seedUser();
  createdUserIds.push(userId);

  return await seedChat({ userId, createdAt: "2026-06-01 10:00:00", title });
};

const readTitle = async (chatId: string): Promise<string> => {
  const [row] = await db
    .select({ title: chat.title })
    .from(chat)
    .where(eq(chat.id, chatId));

  return row.title;
};

describe("the generated title of a new chat against a real database", () => {
  afterEach(async () => {
    await deleteUsers(createdUserIds.splice(0));
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("replaces the placeholder", async () => {
    // Arrange
    const chatId = await seedTitledChat(PLACEHOLDER);

    // Act
    await updateChatTitle({
      chatId,
      title: GENERATED,
      placeholderTitle: PLACEHOLDER,
    });

    // Assert
    expect(await readTitle(chatId)).toBe(GENERATED);
  });

  it("leaves a title the user gave meanwhile", async () => {
    // Arrange
    const chatId = await seedTitledChat("Dinner");

    // Act
    await updateChatTitle({
      chatId,
      title: GENERATED,
      placeholderTitle: PLACEHOLDER,
    });

    // Assert
    expect(await readTitle(chatId)).toBe("Dinner");
  });
});
