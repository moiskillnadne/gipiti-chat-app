import { db } from "@/server/db/connection";
import { checkMessageReportRateLimit } from "@/server/http/rate-limit";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import { getChatOwnedByUser } from "@/server/modules/chat/queries/get-chat-owned-by-user";
import { alertMessageReport } from "@/server/modules/message-reports/alert-message-report";
import { MessageReportStorageError } from "@/server/modules/message-reports/message-report-error";
import type { MessageReportReason } from "@/server/modules/message-reports/message-report-reason";
import { getAnswerOfChat } from "@/server/modules/message-reports/queries/get-answer-of-chat";
import { saveMessageReport } from "@/server/modules/message-reports/queries/save-message-report";

export type ReportMessageInput = {
  userId: string;
  chatId: string;
  messageId: string;
  reason: MessageReportReason;
  /** Trimmed by the caller; an empty one counts as none. */
  comment?: string;
};

export type ReportMessageResult =
  | { status: "reported" }
  | { status: "rate_limited" }
  /**
   * No such chat or it is another user's, no such message in it, or the
   * message is not an answer. One status, so a caller cannot tell them apart.
   */
  | { status: "message_not_found" };

const storeReport = async ({
  userId,
  chatId,
  messageId,
  reason,
  comment,
}: ReportMessageInput) =>
  await db.transaction(async (tx) => {
    const chat = await getChatOwnedByUser({ chatId, userId }, tx);
    const answer = chat
      ? await getAnswerOfChat({ chatId, messageId }, tx)
      : null;
    if (!answer) {
      return null;
    }

    const saved = await saveMessageReport(
      {
        userId,
        chatId,
        messageId,
        modelId: answer.modelId,
        reason,
        comment: comment || null,
      },
      tx
    );

    return { ...saved, modelId: answer.modelId };
  });

/**
 * A user's report on a model answer of their own chat. The owner is told about
 * a new report and about a changed reason, not about a plain repeat.
 */
export const reportMessage = async (
  input: ReportMessageInput
): Promise<ReportMessageResult> => {
  const { userId, chatId, messageId, reason } = input;

  const limit = await checkMessageReportRateLimit(userId);
  if (!limit.success) {
    return { status: "rate_limited" };
  }

  const ids = { userId, chatId, messageId, reason };
  let stored: Awaited<ReturnType<typeof storeReport>>;
  try {
    stored = await storeReport(input);
  } catch (error) {
    // The database's error quotes the comment, so it goes no further.
    console.error("[message-report] not saved", {
      ...ids,
      ...describeErrorSafely(error),
    });
    throw new MessageReportStorageError();
  }

  if (!stored) {
    return { status: "message_not_found" };
  }

  console.info("[message-report]", ids);
  if (stored.isNewReason) {
    alertMessageReport({
      ...ids,
      reportId: stored.id,
      modelId: stored.modelId,
      hasComment: Boolean(input.comment),
    });
  }

  return { status: "reported" };
};
