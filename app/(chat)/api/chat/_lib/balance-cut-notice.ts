import type { UIMessageChunk } from "ai";
import { formatEmailBonusAmount } from "@/lib/billing/email-bonus-offer";
import { getTranslations } from "@/lib/i18n/translate";
import { canGetEmailBonus } from "@/server/modules/billing/can-get-email-bonus";

/** API v1 knows the notice in a live stream by this id. */
export const BALANCE_CUT_NOTICE_PART_ID = "balance-cut-notice";

/**
 * The balance really cut the answer: its cap was sent with the last step, and
 * the model ran into a length limit. A cap the answer stayed within is not one.
 */
export const isCutByBalance = (
  finishReason: string | undefined,
  wasLastStepBalanceCapped: boolean
): boolean => finishReason === "length" && wasLastStepBalanceCapped;

const buildNoticeText = async (userId: string): Promise<string> => {
  const t = await getTranslations("chat");
  return (await canGetEmailBonus(userId))
    ? t("errors.answerCutByBalanceEmailBonusAssistant", {
        amount: formatEmailBonusAmount(),
      })
    : t("errors.answerCutByBalanceAssistant");
};

/**
 * A step whose output the balance capped ends in mid-sentence, or with no text
 * at all. Say so: add a text part of its own before the stream's `finish`. It
 * is done in the stream, not with `writer.write` in `onEnd`, which can run
 * before the model's last text has passed through. The email bonus is looked up
 * only when the notice is really written.
 */
export const appendBalanceCutNotice = (
  stream: ReadableStream<UIMessageChunk>,
  wasLastStepBalanceCapped: () => boolean,
  userId: string
): ReadableStream<UIMessageChunk> =>
  stream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      async transform(chunk, controller) {
        if (
          chunk.type === "finish" &&
          isCutByBalance(chunk.finishReason, wasLastStepBalanceCapped())
        ) {
          const text = await buildNoticeText(userId);
          controller.enqueue({
            type: "text-start",
            id: BALANCE_CUT_NOTICE_PART_ID,
          });
          controller.enqueue({
            type: "text-delta",
            id: BALANCE_CUT_NOTICE_PART_ID,
            delta: text,
          });
          controller.enqueue({
            type: "text-end",
            id: BALANCE_CUT_NOTICE_PART_ID,
          });
        }
        controller.enqueue(chunk);
      },
    })
  );
