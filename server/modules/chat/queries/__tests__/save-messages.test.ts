import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DBMessage } from "@/server/db/schema";
import { saveMessages } from "@/server/modules/chat/queries/save-messages";

const { insertMock, whereMock } = vi.hoisted(() => ({
  insertMock: vi.fn<() => Promise<void>>(),
  whereMock: vi.fn<() => Promise<void>>(),
}));

vi.mock("@/server/db/connection", () => ({
  db: {
    insert: () => ({ values: () => ({ onConflictDoNothing: insertMock }) }),
    update: () => ({ set: () => ({ where: whereMock }) }),
  },
}));

const CHAT_ID = "3f0b2c1e-6f0a-4d53-9f0e-1c2d3e4f5a6b";

const messages: DBMessage[] = [
  {
    id: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
    chatId: CHAT_ID,
    role: "user",
    parts: [],
    attachments: [],
    createdAt: new Date("2026-12-25T10:00:00Z"),
    modelId: null,
  },
];

describe("saveMessages", () => {
  beforeEach(() => {
    insertMock.mockReset().mockResolvedValue(undefined);
    whereMock.mockReset().mockResolvedValue(undefined);
  });

  it("saves the messages when the last message time cannot be written", async () => {
    const logError = vi.spyOn(console, "error").mockReturnValue();
    whereMock.mockRejectedValue(new Error("lock timeout"));

    await expect(saveMessages({ messages })).resolves.toBeUndefined();

    expect(logError).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ chatIds: [CHAT_ID] })
    );
    logError.mockRestore();
  });

  it("does not touch the chat when the messages are not stored", async () => {
    insertMock.mockRejectedValue(new Error("connection lost"));

    await expect(saveMessages({ messages })).rejects.toThrow();

    expect(whereMock).not.toHaveBeenCalled();
  });
});
