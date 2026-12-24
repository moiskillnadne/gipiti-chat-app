import type { UIMessageChunk } from "ai";
import { getTranslations } from "@/lib/i18n/translate";

const NOTICE_PART_ID = "balance-cut-notice";

/**
 * A step whose output the balance capped ends in mid-sentence, or with no text
 * at all. Say so: add a text part of its own before the stream's `finish`. It
 * is done in the stream, not with `writer.write` in `onEnd`, which can run
 * before the model's last text has passed through.
 */
export const appendBalanceCutNotice = (
  stream: ReadableStream<UIMessageChunk>,
  isBalanceCapped: () => boolean
): ReadableStream<UIMessageChunk> =>
  stream.pipeThrough(
    new TransformStream<UIMessageChunk, UIMessageChunk>({
      async transform(chunk, controller) {
        if (
          chunk.type === "finish" &&
          chunk.finishReason === "length" &&
          isBalanceCapped()
        ) {
          const t = await getTranslations("chat");
          controller.enqueue({ type: "text-start", id: NOTICE_PART_ID });
          controller.enqueue({
            type: "text-delta",
            id: NOTICE_PART_ID,
            delta: t("errors.answerCutByBalanceAssistant"),
          });
          controller.enqueue({ type: "text-end", id: NOTICE_PART_ID });
        }
        controller.enqueue(chunk);
      },
    })
  );
