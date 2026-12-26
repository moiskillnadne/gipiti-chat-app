import type { DueChat } from "@/server/modules/memory/process-chat";

export const SECRET_TEXT = "the draft is due on the twentieth of January";
export const NOW = new Date("2026-12-26T12:00:00Z");

export const messageOf = (text: string) => ({
  id: "message-1",
  role: "user",
  parts: [{ type: "text", text }],
  createdAt: new Date("2026-12-26T10:00:00Z"),
});

export const lostFact = (lostSource: "gone" | "rewritten") => ({
  id: "fact-1",
  text: "Old",
  kind: "fact" as const,
  origin: "chat" as const,
  sourceMessageId: "message-1",
  lostSource,
});

export const state: DueChat = {
  chatId: "chat-1",
  memoryId: "memory-1",
  readFrom: null,
  processedThrough: null,
  dueAt: new Date("2026-12-26T11:00:00Z"),
  attempts: 0,
};
