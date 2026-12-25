import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { saveChat } from "@/server/modules/chat/queries/save-chat";

const { valuesMock } = vi.hoisted(() => ({
  valuesMock: vi.fn<(row: { projectId?: string }) => Promise<void>>(),
}));

vi.mock("@/server/db/connection", () => ({
  db: { insert: () => ({ values: valuesMock }) },
}));

const CHAT_ID = "3f0b2c1e-6f0a-4d53-9f0e-1c2d3e4f5a6b";

const newChat = {
  id: CHAT_ID,
  userId: "user-1",
  title: "Chat",
  modelId: "gpt-6-luna",
  projectId: "project-1",
};

/** Shaped like Drizzle's error: the driver's fields sit on `cause`. */
const violation = (code: string, constraintName: string): Error =>
  new Error("Failed query", {
    cause: Object.assign(new Error("violation"), {
      code,
      constraint_name: constraintName,
    }),
  });

const savedProjectIds = (): (string | undefined)[] =>
  valuesMock.mock.calls.map(([row]) => row.projectId);

describe("saveChat", () => {
  beforeEach(() => {
    valuesMock.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("saves the chat without a project that was deleted meanwhile", async () => {
    const logWarning = vi.spyOn(console, "warn").mockReturnValue();
    valuesMock.mockRejectedValueOnce(
      violation("23503", "Chat_project_id_Project_id_fk")
    );

    await saveChat(newChat);

    expect(savedProjectIds()).toEqual(["project-1", undefined]);
    expect(logWarning).toHaveBeenCalledWith(expect.any(String), {
      chatId: CHAT_ID,
    });
  });

  it.each([
    ["another foreign key", violation("23503", "Chat_userId_User_id_fk")],
    ["a duplicate chat", violation("23505", "Chat_pkey")],
    ["a lost connection", new Error("connection lost")],
  ])("fails without a second insert on %s", async (_name, error) => {
    valuesMock.mockRejectedValue(error);

    await expect(saveChat(newChat)).rejects.toThrow();

    expect(valuesMock).toHaveBeenCalledTimes(1);
  });
});
