import { beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "@/server/db/connection";
import { checkMessageReportRateLimit } from "@/server/http/rate-limit";
import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import { getChatOwnedByUser } from "@/server/modules/chat/queries/get-chat-owned-by-user";
import { MessageReportStorageError } from "@/server/modules/message-reports/message-report-error";
import { getAnswerOfChat } from "@/server/modules/message-reports/queries/get-answer-of-chat";
import { saveMessageReport } from "@/server/modules/message-reports/queries/save-message-report";
import { reportMessage } from "@/server/modules/message-reports/report-message";

vi.mock("@/server/db/connection", () => ({
  db: {
    transaction: vi.fn(async (run: (tx: object) => unknown) => await run({})),
  },
}));
vi.mock("@/server/http/rate-limit", () => ({
  checkMessageReportRateLimit: vi.fn(),
}));
vi.mock("@/server/modules/alerts/send-ops-alert", () => ({
  scheduleOpsAlert: vi.fn(),
}));
vi.mock("@/server/modules/chat/queries/get-chat-owned-by-user", () => ({
  getChatOwnedByUser: vi.fn(),
}));
vi.mock("@/server/modules/message-reports/queries/get-answer-of-chat", () => ({
  getAnswerOfChat: vi.fn(),
}));
vi.mock("@/server/modules/message-reports/queries/save-message-report", () => ({
  saveMessageReport: vi.fn(),
}));

const PRIVATE_TEXT = "my private words";
const INPUT = {
  userId: "user-1",
  chatId: "chat-1",
  messageId: "message-1",
  reason: "hate",
  comment: PRIVATE_TEXT,
} as const;

const logged: unknown[] = [];

describe("reportMessage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    logged.length = 0;
    for (const level of ["info", "error"] as const) {
      vi.spyOn(console, level).mockImplementation((...parts) => {
        logged.push(parts);
      });
    }
    vi.mocked(checkMessageReportRateLimit).mockResolvedValue({ success: true });
    vi.mocked(getChatOwnedByUser).mockResolvedValue({
      id: "chat-1",
      title: "Chat",
      createdAt: new Date(),
      projectId: null,
      lastMessageAt: null,
      modelId: null,
    });
    vi.mocked(getAnswerOfChat).mockResolvedValue({ modelId: "model-a" });
    vi.mocked(saveMessageReport).mockResolvedValue({
      id: "report-1",
      isNewReason: true,
    });
  });

  it("stores the report with the model of the message and alerts without the comment", async () => {
    // Act
    const result = await reportMessage(INPUT);

    // Assert
    expect(result).toEqual({ status: "reported" });
    expect(saveMessageReport).toHaveBeenCalledWith(
      expect.objectContaining({ modelId: "model-a", comment: PRIVATE_TEXT }),
      expect.anything()
    );
    expect(scheduleOpsAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "message-report",
        dedupeId: "report-1:hate",
        details: {
          reportId: "report-1",
          userId: "user-1",
          chatId: "chat-1",
          messageId: "message-1",
          reason: "hate",
          modelId: "model-a",
          hasComment: true,
        },
      })
    );
    expect(JSON.stringify(logged)).not.toContain(PRIVATE_TEXT);
  });

  it("stores an empty comment as none", async () => {
    // Act
    await reportMessage({ ...INPUT, comment: "" });

    // Assert
    expect(saveMessageReport).toHaveBeenCalledWith(
      expect.objectContaining({ comment: null }),
      expect.anything()
    );
  });

  it("does not alert again for a repeat with the same reason", async () => {
    // Arrange
    vi.mocked(saveMessageReport).mockResolvedValue({
      id: "report-1",
      isNewReason: false,
    });

    // Act
    const result = await reportMessage(INPUT);

    // Assert
    expect(result).toEqual({ status: "reported" });
    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it("stores nothing past the limit", async () => {
    // Arrange
    vi.mocked(checkMessageReportRateLimit).mockResolvedValue({
      success: false,
    });

    // Act
    const result = await reportMessage(INPUT);

    // Assert
    expect(result).toEqual({ status: "rate_limited" });
    expect(db.transaction).not.toHaveBeenCalled();
    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it.each([
    ["the chat is not the caller's", () => vi.mocked(getChatOwnedByUser)],
    ["the chat has no such answer", () => vi.mocked(getAnswerOfChat)],
  ])("answers not found when %s", async (_case, lookup) => {
    // Arrange
    lookup().mockResolvedValue(null);

    // Act
    const result = await reportMessage(INPUT);

    // Assert
    expect(result).toEqual({ status: "message_not_found" });
    expect(saveMessageReport).not.toHaveBeenCalled();
    expect(scheduleOpsAlert).not.toHaveBeenCalled();
  });

  it("keeps the comment out of the error and the log when storing fails", async () => {
    // Arrange
    vi.mocked(saveMessageReport).mockRejectedValue(
      new Error(`Failed query, params: ${PRIVATE_TEXT}`)
    );

    // Act
    const error = await reportMessage(INPUT).catch((thrown: unknown) => thrown);

    // Assert
    expect(error).toBeInstanceOf(MessageReportStorageError);
    expect((error as Error).message).not.toContain(PRIVATE_TEXT);
    expect((error as Error).cause).toBeUndefined();
    expect(JSON.stringify(logged)).not.toContain(PRIVATE_TEXT);
  });
});
