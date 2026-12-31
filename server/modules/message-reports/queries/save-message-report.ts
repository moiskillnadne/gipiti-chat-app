import { and, eq, sql } from "drizzle-orm";

import { type DatabaseExecutor, db } from "@/server/db/connection";
import { messageReport } from "@/server/db/schema";
import type { MessageReportReason } from "@/server/modules/message-reports/message-report-reason";

export type NewMessageReport = {
  userId: string;
  chatId: string;
  messageId: string;
  modelId: string | null;
  reason: MessageReportReason;
  comment: string | null;
};

export type SavedMessageReport = {
  id: string;
  /** False when the same reason was already reported on this answer. */
  isNewReason: boolean;
};

/**
 * One report per user and answer: a repeated one replaces the first. Run it in
 * a transaction. The insert waits for a concurrent one of the same pair, and
 * the earlier row is locked before its reason is read, so of two concurrent
 * reports with one reason only one is new.
 */
export const saveMessageReport = async (
  report: NewMessageReport,
  executor: DatabaseExecutor = db
): Promise<SavedMessageReport> => {
  const [inserted] = await executor
    .insert(messageReport)
    .values(report)
    .onConflictDoNothing({
      target: [messageReport.userId, messageReport.messageId],
    })
    .returning({ id: messageReport.id });
  if (inserted) {
    return { id: inserted.id, isNewReason: true };
  }

  const isSameReport = and(
    eq(messageReport.userId, report.userId),
    eq(messageReport.messageId, report.messageId)
  );
  const [earlier] = await executor
    .select({ id: messageReport.id, reason: messageReport.reason })
    .from(messageReport)
    .where(isSameReport)
    .for("update");

  await executor
    .update(messageReport)
    .set({
      chatId: report.chatId,
      modelId: report.modelId,
      reason: report.reason,
      comment: report.comment,
      createdAt: sql`now()`,
    })
    .where(isSameReport);

  return { id: earlier.id, isNewReason: earlier.reason !== report.reason };
};
