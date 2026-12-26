import { isPresentationMediaType } from "@/lib/attachments/presentation-types";
import type { ChatMessage } from "@/lib/types";

export type TemplateFile = {
  url: string;
  /** As the user's file was called, made safe to quote. */
  name: string;
};

const MAX_NAME_LENGTH = 80;
/** Controls, and what could end the quotes or the bracket it is shown in. */
const UNQUOTABLE = /[\p{C}"«»<>[\]{}`]+/gu;

const toQuotableName = (name: string): string =>
  name
    .replace(UNQUOTABLE, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_NAME_LENGTH) || "presentation.pptx";

/**
 * The presentation attached last in a conversation, which the `generatePptx`
 * tool builds on. Found here, so that the model never sees or names an
 * address. Undefined when none is attached.
 */
export const resolveLatestTemplate = (
  messages: ChatMessage[]
): TemplateFile | undefined => {
  for (const message of [...messages].reverse()) {
    for (const part of [...message.parts].reverse()) {
      if (part.type === "file" && isPresentationMediaType(part.mediaType)) {
        const file = part as { filename?: string; name?: string };
        return {
          url: part.url,
          name: toQuotableName(file.filename ?? file.name ?? ""),
        };
      }
    }
  }
  return;
};
