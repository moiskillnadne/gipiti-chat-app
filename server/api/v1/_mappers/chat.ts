import type { ChatDto } from "@/server/api/v1/_schemas/chat";

type ChatSummary = {
  id: string;
  title: string;
  createdAt: Date;
  projectId: string | null;
  lastMessageAt: Date | null;
  /** The model the chat is bound to (`withBoundModels`). */
  modelId?: string | null;
};

/** Leaves out the owner and the last context, which clients do not see. */
export const toChatDto = (row: ChatSummary): ChatDto => ({
  id: row.id,
  title: row.title,
  createdAt: row.createdAt.toISOString(),
  projectId: row.projectId,
  modelId: row.modelId,
  // A deleted project leaves the stored time behind; it is no longer kept.
  lastMessageAt: row.projectId
    ? (row.lastMessageAt?.toISOString() ?? null)
    : null,
});
