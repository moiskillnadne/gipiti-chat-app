import { scheduleOpsAlert } from "@/server/modules/alerts/send-ops-alert";

/**
 * An image or video was delivered and the gateway gave no cost, so nothing is
 * charged: the owner is told, once an hour per model.
 */
export const alertMediaWithoutCost = ({
  mediaType,
  modelId,
  userId,
  chatId,
}: {
  mediaType: "image" | "video";
  modelId: string;
  userId: string;
  chatId: string;
}): void => {
  scheduleOpsAlert({
    key: "chat-media-without-cost",
    dedupeId: modelId,
    title:
      mediaType === "image"
        ? "Картинка отдана бесплатно: нет стоимости"
        : "Видео отдано бесплатно: нет стоимости",
    message:
      "Шлюз не сообщил стоимость, пользователь получил результат и ничего не заплатил, а нам он мог стоить денег. Проверьте эту модель и отчёт Vercel AI Gateway.",
    details: { mediaType, modelId, userId, chatId },
  });
};
