import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { db } from "@/server/db/connection";
import { chat } from "@/server/db/schema";
import {
  deleteUsers,
  seedChat,
  seedMessage,
  seedUser,
} from "@/server/modules/chat/__integration__/seed-chat-data";
import { getLastAssistantModelId } from "@/server/modules/chat/queries/get-last-assistant-model-id";
import { pinChatModel } from "@/server/modules/chat/queries/pin-chat-model";
import { saveChat } from "@/server/modules/chat/queries/save-chat";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

const MODEL_A = "gpt-6-luna";
const MODEL_B = "gpt-6-sol";
const MODEL_C = "flux-2-max";

const createdUserIds: string[] = [];

const seedTestUser = async (): Promise<string> => {
  const userId = await seedUser();
  createdUserIds.push(userId);

  return userId;
};

const readStoredModelId = async (chatId: string): Promise<string | null> => {
  const [row] = await db
    .select({ modelId: chat.modelId })
    .from(chat)
    .where(eq(chat.id, chatId));

  return row.modelId;
};

describe("the model of a chat against a real database", () => {
  beforeEach(() => {
    createdUserIds.length = 0;
  });

  afterEach(async () => {
    await deleteUsers(createdUserIds);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  describe("saveChat", () => {
    it("stores the model the chat is created with", async () => {
      // Arrange
      const userId = await seedTestUser();
      const chatId = randomUUID();

      // Act
      await saveChat({ id: chatId, userId, title: "New", modelId: MODEL_A });

      // Assert
      expect(await readStoredModelId(chatId)).toBe(MODEL_A);
    });
  });

  describe("getLastAssistantModelId", () => {
    it("answers null for an empty chat", async () => {
      // Arrange
      const userId = await seedTestUser();
      const chatId = await seedChat({
        userId,
        createdAt: "2026-01-01 10:00:00",
      });

      // Act
      const modelId = await getLastAssistantModelId({ chatId });

      // Assert
      expect(modelId).toBeNull();
    });

    it("answers null for a chat with only a user message", async () => {
      // Arrange
      const userId = await seedTestUser();
      const chatId = await seedChat({
        userId,
        createdAt: "2026-01-01 10:00:00",
      });
      await seedMessage({ chatId, createdAt: "2026-01-01 10:00:01" });

      // Act
      const modelId = await getLastAssistantModelId({ chatId });

      // Assert
      expect(modelId).toBeNull();
    });

    it("skips an assistant message that recorded no model", async () => {
      // Arrange
      const userId = await seedTestUser();
      const chatId = await seedChat({
        userId,
        createdAt: "2026-01-01 10:00:00",
      });
      await seedMessage({
        chatId,
        createdAt: "2026-01-01 10:00:01",
        role: "assistant",
        modelId: MODEL_A,
      });
      await seedMessage({
        chatId,
        createdAt: "2026-01-01 10:00:02",
        role: "assistant",
        modelId: null,
      });

      // Act
      const modelId = await getLastAssistantModelId({ chatId });

      // Assert
      expect(modelId).toBe(MODEL_A);
    });

    it("answers with the model of the latest assistant message by createdAt", async () => {
      // Arrange
      const userId = await seedTestUser();
      const chatId = await seedChat({
        userId,
        createdAt: "2026-01-01 10:00:00",
      });
      // Inserted out of order: the answer is chosen by time, not by insertion.
      await seedMessage({
        chatId,
        createdAt: "2026-01-01 10:00:05",
        role: "assistant",
        modelId: MODEL_B,
      });
      await seedMessage({
        chatId,
        createdAt: "2026-01-01 10:00:01",
        role: "assistant",
        modelId: MODEL_A,
      });
      await seedMessage({ chatId, createdAt: "2026-01-01 10:00:09" });

      // Act
      const modelId = await getLastAssistantModelId({ chatId });

      // Assert
      expect(modelId).toBe(MODEL_B);
    });

    it("ignores the messages of other chats", async () => {
      // Arrange
      const userId = await seedTestUser();
      const emptyChatId = await seedChat({
        userId,
        createdAt: "2026-01-01 10:00:00",
      });
      const otherChatId = await seedChat({
        userId,
        createdAt: "2026-01-02 10:00:00",
      });
      await seedMessage({
        chatId: otherChatId,
        createdAt: "2026-01-02 10:00:01",
        role: "assistant",
        modelId: MODEL_A,
      });

      // Act
      const modelId = await getLastAssistantModelId({ chatId: emptyChatId });

      // Assert
      expect(modelId).toBeNull();
    });
  });

  describe("pinChatModel", () => {
    it("pins a chat that has no model when null is expected", async () => {
      // Arrange
      const userId = await seedTestUser();
      const chatId = await seedChat({
        userId,
        createdAt: "2026-01-01 10:00:00",
      });

      // Act
      const result = await pinChatModel({
        chatId,
        modelId: MODEL_A,
        expectedModelId: null,
      });

      // Assert
      expect(result).toEqual({ status: "pinned" });
      expect(await readStoredModelId(chatId)).toBe(MODEL_A);
    });

    it("replaces a stale model when the stored one is the expected one", async () => {
      // Arrange
      const userId = await seedTestUser();
      const chatId = await seedChat({
        userId,
        createdAt: "2026-01-01 10:00:00",
        modelId: "sonar-pro",
      });

      // Act
      const result = await pinChatModel({
        chatId,
        modelId: MODEL_A,
        expectedModelId: "sonar-pro",
      });

      // Assert
      expect(result).toEqual({ status: "pinned" });
      expect(await readStoredModelId(chatId)).toBe(MODEL_A);
    });

    it("leaves the chat alone and returns the stored model when the expectation is wrong", async () => {
      // Arrange
      const userId = await seedTestUser();
      const chatId = await seedChat({
        userId,
        createdAt: "2026-01-01 10:00:00",
        modelId: MODEL_B,
      });

      // Act
      const result = await pinChatModel({
        chatId,
        modelId: MODEL_A,
        expectedModelId: null,
      });

      // Assert
      expect(result).toEqual({ status: "lost", currentModelId: MODEL_B });
      expect(await readStoredModelId(chatId)).toBe(MODEL_B);
    });

    it("tells a chat that does not exist from a lost race", async () => {
      // Act
      const result = await pinChatModel({
        chatId: randomUUID(),
        modelId: MODEL_A,
        expectedModelId: null,
      });

      // Assert
      expect(result).toEqual({ status: "missing" });
    });

    it("lets only the first of two pins that expect the same model win", async () => {
      // Arrange
      const userId = await seedTestUser();
      const chatId = await seedChat({
        userId,
        createdAt: "2026-01-01 10:00:00",
      });

      // Act: issued together, but the compare-and-set outcome is what is
      // asserted, not a particular interleaving
      const results = await Promise.all([
        pinChatModel({ chatId, modelId: MODEL_A, expectedModelId: null }),
        pinChatModel({ chatId, modelId: MODEL_C, expectedModelId: null }),
      ]);

      // Assert
      const [firstResult, secondResult] = results;
      expect(
        results.filter((result) => result.status === "pinned")
      ).toHaveLength(1);
      const winnerModelId = firstResult.status === "pinned" ? MODEL_A : MODEL_C;
      const loserResult =
        firstResult.status === "pinned" ? secondResult : firstResult;
      expect(loserResult).toEqual({
        status: "lost",
        currentModelId: winnerModelId,
      });
      expect(await readStoredModelId(chatId)).toBe(winnerModelId);
    });
  });
});
