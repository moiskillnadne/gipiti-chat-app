import type { UseChatHelpers } from "@ai-sdk/react";
import equal from "fast-deep-equal";

import type { Attachment, ChatMessage } from "@/lib/types";

type ComparedProps = {
  input: string;
  status: UseChatHelpers<ChatMessage>["status"];
  attachments: Attachment[];
  onSelectModel: (modelId: string) => void;
};

/**
 * What re-renders the composer. `isVoiceInputEnabled` is not compared: the
 * server component reads the flag once per page render, so it is the same for
 * the life of the composer (a flag change arrives with a navigation that
 * remounts it).
 */
export const areComposerPropsEqual = (
  prevProps: ComparedProps,
  nextProps: ComparedProps
): boolean =>
  prevProps.input === nextProps.input &&
  prevProps.status === nextProps.status &&
  prevProps.onSelectModel === nextProps.onSelectModel &&
  equal(prevProps.attachments, nextProps.attachments);
