import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  deleteUsers,
  seedChat,
  seedUser,
} from "@/server/modules/chat/__integration__/seed-chat-data";
import { deleteMessagesFrom } from "@/server/modules/chat/queries/delete-messages-from";
import { getMessageCreatedAt } from "@/server/modules/chat/queries/get-message-created-at";
import { getMessagesByChatId } from "@/server/modules/chat/queries/get-messages-by-chat-id";
import { saveMessages } from "@/server/modules/chat/queries/save-messages";
import { closeDatabaseConnection } from "@/tests/integration/helpers";
import {
  isTurnSuperseded,
  resolveUserMessageCreatedAt,
} from "../turn-superseded";

const createdUserIds: string[] = [];

const buildUserMessage = (chatId: string, id: string, createdAt: Date) => ({
  id,
  chatId,
  role: "user",
  parts: [{ type: "text", text: "hello" }],
  attachments: [],
  createdAt,
  modelId: null,
});

describe("the turn's user message timestamp against a real database", () => {
  beforeEach(() => {
    createdUserIds.length = 0;
  });

  afterEach(async () => {
    await deleteUsers(createdUserIds);
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("is not superseded right after the message is stored, and is after a delete and re-save", async () => {
    // Arrange
    const userId = await seedUser();
    createdUserIds.push(userId);
    const chatId = await seedChat({ userId, createdAt: "2026-06-01 10:00:00" });
    const messageId = randomUUID();
    const insertedCreatedAt = new Date();

    // Act: the turn stores the message and resolves its timestamp as prepareChatTurn does.
    await saveMessages({
      messages: [buildUserMessage(chatId, messageId, insertedCreatedAt)],
    });
    const turnCreatedAt = resolveUserMessageCreatedAt(
      await getMessagesByChatId({ id: chatId }),
      messageId,
      insertedCreatedAt
    );
    const storedCreatedAt = await getMessageCreatedAt({
      id: messageId,
      chatId,
    });

    // Assert
    expect(isTurnSuperseded(turnCreatedAt, storedCreatedAt)).toBe(false);

    // Act: an edit or retry deletes the message and sends it again later.
    await deleteMessagesFrom({ chatId, messageId });
    await saveMessages({
      messages: [
        buildUserMessage(
          chatId,
          messageId,
          new Date(insertedCreatedAt.getTime() + 5000)
        ),
      ],
    });

    // Assert
    expect(
      isTurnSuperseded(
        turnCreatedAt,
        await getMessageCreatedAt({ id: messageId, chatId })
      )
    ).toBe(true);
  });

  it("finds no timestamp for a message of another chat", async () => {
    const userId = await seedUser();
    createdUserIds.push(userId);
    const chatId = await seedChat({ userId, createdAt: "2026-06-01 10:00:00" });
    const messageId = randomUUID();
    await saveMessages({
      messages: [buildUserMessage(chatId, messageId, new Date())],
    });

    const found = await getMessageCreatedAt({
      id: messageId,
      chatId: randomUUID(),
    });

    expect(found).toBeUndefined();
  });
});
