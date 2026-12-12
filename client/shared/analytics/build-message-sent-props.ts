import type { AnalyticsEventProps } from "@/core/analytics/events";
import {
  isImageGenerationModel,
  isVideoGenerationModel,
} from "@/lib/ai/models";

type MessageSentInput = {
  modelId: string;
  /** The user message as it leaves the composer; only part types are read. */
  parts: ReadonlyArray<{ type: string }>;
  wasChatEmpty: boolean;
};

/** Props of `message_sent`: no text, no file names, only the shape of the turn. */
export const buildMessageSentProps = ({
  modelId,
  parts,
  wasChatEmpty,
}: MessageSentInput): AnalyticsEventProps<"message_sent"> => {
  let mode: AnalyticsEventProps<"message_sent">["mode"] = "text";
  if (isImageGenerationModel(modelId)) {
    mode = "image";
  } else if (isVideoGenerationModel(modelId)) {
    mode = "video";
  }

  return {
    modelId,
    mode,
    isFirstInChat: wasChatEmpty,
    hasAttachments: parts.some((part) => part.type === "file"),
  };
};
