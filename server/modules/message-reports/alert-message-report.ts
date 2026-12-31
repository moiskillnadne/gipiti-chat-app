import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import type { MessageReportReason } from "@/server/modules/message-reports/message-report-reason";

export type MessageReportAlert = {
  reportId: string;
  userId: string;
  chatId: string;
  messageId: string;
  modelId: string | null;
  reason: MessageReportReason;
  hasComment: boolean;
};

/**
 * Tells the owner about a report. Ids, the reason and the model only: never
 * the comment or the answer. Never throws and never makes the request wait.
 */
export const alertMessageReport = ({
  reportId,
  ...details
}: MessageReportAlert): void => {
  scheduleOpsAlert({
    key: "message-report",
    title: "Жалоба на ответ модели",
    message:
      "Денег не касается. Комментарий пользователя, если он есть, лежит в таблице MessageReport.",
    details: { reportId, ...details },
    dedupeId: `${reportId}:${details.reason}`,
  });
};
