import { isPresentationMediaType } from "@/lib/attachments/presentation-types";
import type { ChatMessage } from "@/lib/types";

/**
 * The URL of the presentation attached last in a conversation, which the
 * `generatePptx` tool builds on. Found here, so that the model never sees or
 * names an address. Undefined when none is attached.
 */
export const resolveLatestTemplateUrl = (
  messages: ChatMessage[]
): string | undefined => {
  for (const message of [...messages].reverse()) {
    for (const part of [...message.parts].reverse()) {
      if (part.type === "file" && isPresentationMediaType(part.mediaType)) {
        return part.url;
      }
    }
  }
  return;
};
