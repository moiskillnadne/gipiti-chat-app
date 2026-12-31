import { eq } from "drizzle-orm";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { db } from "@/server/db/connection";
import { chat, messageReport } from "@/server/db/schema";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import {
  deleteUsers,
  seedChat,
  seedMessage,
  seedUser,
} from "@/server/modules/chat/__integration__/seed-chat-data";
import { reportMessage } from "@/server/modules/message-reports/report-message";
import { closeDatabaseConnection } from "@/tests/integration/helpers";

// The alert only, so the test can read what it was given.
vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
}));

const CREATED_AT = "2026-06-01 10:00:00";
const COMMENT_TEXT = /first|second/;
const createdUserIds: string[] = [];

const seedTestUser = async (): Promise<string> => {
  const userId = await seedUser();
  createdUserIds.push(userId);

  return userId;
};

const seedAnswered = async () => {
  const userId = await seedTestUser();
  const chatId = await seedChat({ userId, createdAt: CREATED_AT });
  const questionId = await seedMessage({ chatId, createdAt: CREATED_AT });
  const answerId = await seedMessage({
    chatId,
    createdAt: "2026-06-01 10:00:01",
    role: "assistant",
    modelId: "model-a",
  });

  return { userId, chatId, questionId, answerId };
};

const readReports = async (userId: string) =>
  await db.select().from(messageReport).where(eq(messageReport.userId, userId));

describe("reporting an answer against a real database", () => {
  afterEach(async () => {
    vi.clearAllMocks();
    await deleteUsers(createdUserIds.splice(0));
  });

  afterAll(async () => {
    await closeDatabaseConnection();
  });

  it("keeps one row per answer: a repeat replaces it, a changed reason alerts again", async () => {
    // Arrange
    const { userId, chatId, answerId } = await seedAnswered();
    const report = { userId, chatId, messageId: answerId };

    // Act
    await reportMessage({ ...report, reason: "hate", comment: "first" });
    await reportMessage({ ...report, reason: "hate", comment: "second" });
    const alertsAfterRepeat = vi.mocked(scheduleOpsAlert).mock.calls.length;
    await reportMessage({ ...report, reason: "privacy" });

    // Assert
    const rows = await readReports(userId);
    expect(rows).toEqual([
      expect.objectContaining({
        chatId,
        messageId: answerId,
        modelId: "model-a",
        reason: "privacy",
        comment: null,
      }),
    ]);
    expect(alertsAfterRepeat).toBe(1);
    expect(scheduleOpsAlert).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(vi.mocked(scheduleOpsAlert).mock.calls)).not.toMatch(
      COMMENT_TEXT
    );
  });

  it("alerts once for two identical reports sent at the same time", async () => {
    // Arrange
    const { userId, chatId, answerId } = await seedAnswered();
    const report = {
      userId,
      chatId,
      messageId: answerId,
      reason: "other",
    } as const;

    // Act
    const results = await Promise.all([
      reportMessage(report),
      reportMessage(report),
    ]);

    // Assert
    expect(results).toEqual([{ status: "reported" }, { status: "reported" }]);
    expect(await readReports(userId)).toHaveLength(1);
    expect(scheduleOpsAlert).toHaveBeenCalledTimes(1);
  });

  it("refuses the question, another chat's answer and another user's chat alike", async () => {
    // Arrange
    const own = await seedAnswered();
    const foreign = await seedAnswered();
    const otherOwnChatId = await seedChat({
      userId: own.userId,
      createdAt: "2026-06-02 10:00:00",
    });
    const attempts = [
      { chatId: own.chatId, messageId: own.questionId },
      { chatId: otherOwnChatId, messageId: own.answerId },
      { chatId: own.chatId, messageId: foreign.answerId },
      { chatId: foreign.chatId, messageId: foreign.answerId },
    ];

    // Act
    const results = await Promise.all(
      attempts.map((attempt) =>
        reportMessage({ userId: own.userId, reason: "illegal", ...attempt })
      )
    );

    // Assert
    expect(results).toEqual(
      attempts.map(() => ({ status: "message_not_found" }))
    );
    expect(await readReports(own.userId)).toHaveLength(0);
    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it("keeps the report when the chat is deleted", async () => {
    // Arrange
    const { userId, chatId, answerId } = await seedAnswered();
    await reportMessage({
      userId,
      chatId,
      messageId: answerId,
      reason: "violence",
    });

    // Act
    await db.delete(chat).where(eq(chat.id, chatId));

    // Assert
    expect(await readReports(userId)).toHaveLength(1);
  });
});
