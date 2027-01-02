import { eq } from "drizzle-orm";

import type { DatabaseExecutor } from "@/server/db/connection";
import {
  analyticsEvent,
  apiKey,
  cancellationFeedback,
  document,
  emailConsent,
  emailSend,
  emailState,
  memory,
  messageReport,
  project,
  projectFile,
  promptFavorite,
  quizResponse,
  upload,
  userActivityDay,
  voiceSession,
} from "@/server/db/schema";
import { deleteChatRowsOfUser } from "@/server/modules/chat/queries/delete-chat-rows";
import { deleteIntegrationData } from "@/server/modules/integrations/queries/delete-integration-data";
import { queueAccountBlobs } from "@/server/modules/uploads/queries/queue-account-blobs";

/**
 * Deletes what the account made and what was recorded about it, and queues its
 * files. Lock order: projects, memory (a memory pass holds it and then
 * references a chat), chats. Can be run again: it takes what appeared since.
 */
export const deleteAccountContent = async (
  userId: string,
  executor: DatabaseExecutor
): Promise<void> => {
  await executor
    .select({ id: project.id })
    .from(project)
    .where(eq(project.userId, userId))
    .orderBy(project.id)
    .for("update");
  // Facts and chat states go with their memory.
  await executor.delete(memory).where(eq(memory.userId, userId));
  // Votes, messages and streams too; the files of the messages are queued.
  await deleteChatRowsOfUser({ userId, isStrictQueueing: true }, executor);
  await queueAccountBlobs(userId, executor);
  await executor.delete(projectFile).where(eq(projectFile.userId, userId));
  await executor.delete(project).where(eq(project.userId, userId));
  await executor.delete(upload).where(eq(upload.userId, userId));
  await executor.delete(document).where(eq(document.userId, userId));
  await deleteIntegrationData(userId, executor);

  await executor.delete(apiKey).where(eq(apiKey.userId, userId));
  await executor
    .delete(promptFavorite)
    .where(eq(promptFavorite.userId, userId));
  await executor.delete(quizResponse).where(eq(quizResponse.userId, userId));
  await executor
    .delete(userActivityDay)
    .where(eq(userActivityDay.userId, userId));
  await executor
    .delete(analyticsEvent)
    .where(eq(analyticsEvent.userId, userId));
  await executor.delete(voiceSession).where(eq(voiceSession.userId, userId));
  await executor
    .delete(cancellationFeedback)
    .where(eq(cancellationFeedback.userId, userId));
  await executor.delete(messageReport).where(eq(messageReport.userId, userId));
  await executor.delete(emailState).where(eq(emailState.userId, userId));
  await executor.delete(emailConsent).where(eq(emailConsent.userId, userId));
  await executor.delete(emailSend).where(eq(emailSend.userId, userId));
};
