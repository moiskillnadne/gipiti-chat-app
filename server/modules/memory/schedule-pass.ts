import { eq } from "drizzle-orm";

import {
  isImageGenerationModel,
  isVideoGenerationModel,
} from "@/lib/ai/models";
import { db } from "@/server/db/connection";
import { chat } from "@/server/db/schema";
import { getLastAssistantModelId } from "@/server/modules/chat/queries/get-last-assistant-model-id";
import { PASS_DELAY_MS } from "@/server/modules/memory/memory-config";
import {
  type MemoryScope,
  memoryOfChat,
} from "@/server/modules/memory/memory-of-chat";
import { upsertDueChat } from "@/server/modules/memory/queries/chat-memory-states";
import { ensureMemory } from "@/server/modules/memory/queries/memories";

export type ScheduleDeps = {
  isEnabledForUser: (userId: string) => Promise<boolean>;
};

const scheduleChat = async (
  {
    scope,
    chatId,
    readFrom,
  }: { scope: MemoryScope; chatId: string; readFrom: Date | null },
  { isEnabledForUser }: ScheduleDeps
): Promise<void> => {
  if (!(await isEnabledForUser(scope.userId))) {
    return;
  }
  const memory = await ensureMemory(scope);
  if (!memory.isEnabled) {
    return;
  }
  await upsertDueChat({
    chatId,
    memoryId: memory.id,
    readFrom,
    dueAt: new Date(Date.now() + PASS_DELAY_MS),
  });
};

/** After a user message of a text turn: read the chat after a pause. */
export const scheduleMessagePass = async (
  {
    userId,
    chatId,
    projectId,
    messageAt,
  }: {
    userId: string;
    chatId: string;
    /** The project the chat is bound to. */
    projectId: string | null;
    messageAt: Date;
  },
  deps: ScheduleDeps
): Promise<void> => {
  const scope = memoryOfChat({ userId, projectId });
  await scheduleChat({ scope, chatId, readFrom: messageAt }, deps);
};

/**
 * After a chat moved into a project: that memory reads it from the beginning,
 * or from where it stopped when the chat has been there before. A chat moved
 * out of one has nothing to read yet: what was written inside stays there, and
 * its next message schedules it. An image or video chat is not read.
 */
export const scheduleMovedChatPass = async (
  { userId, chatId }: { userId: string; chatId: string },
  deps: ScheduleDeps
): Promise<void> => {
  const [row] = await db
    .select({
      userId: chat.userId,
      projectId: chat.projectId,
      modelId: chat.modelId,
    })
    .from(chat)
    .where(eq(chat.id, chatId));
  if (!(row?.userId === userId && row.projectId)) {
    return;
  }
  const scope = memoryOfChat(row);
  const modelId =
    row.modelId ?? (await getLastAssistantModelId({ chatId })) ?? "";
  if (isImageGenerationModel(modelId) || isVideoGenerationModel(modelId)) {
    return;
  }
  await scheduleChat({ scope, chatId, readFrom: null }, deps);
};
