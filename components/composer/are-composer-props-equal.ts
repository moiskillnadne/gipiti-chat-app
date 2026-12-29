import type { UseChatHelpers } from "@ai-sdk/react";
import equal from "fast-deep-equal";

import type { Attachment, ChatMessage } from "@/lib/types";

type ComparedProps = {
  input: string;
  status: UseChatHelpers<ChatMessage>["status"];
  attachments: Attachment[];
  onSelectModel: (modelId: string) => void;
  questions?: object | null;
};

/**
 * What re-renders the composer.
 */
export const areComposerPropsEqual = (
  prevProps: ComparedProps,
  nextProps: ComparedProps
): boolean =>
  prevProps.input === nextProps.input &&
  prevProps.status === nextProps.status &&
  prevProps.onSelectModel === nextProps.onSelectModel &&
  prevProps.questions === nextProps.questions &&
  equal(prevProps.attachments, nextProps.attachments);
