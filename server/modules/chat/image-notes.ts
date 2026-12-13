import type { FilePart, TextPart } from "ai";

import type { NoteReason } from "./fit-image-bytes";

const nameOf = (part: FilePart): string =>
  part.filename ? ` "${part.filename}"` : "";

/** Reasons where the image is not too large but cannot be read at all. */
const isUnreadable = (reason: NoteReason): boolean =>
  reason === "undecodable" || reason === "unsupported_format";

/**
 * The text that stands in for an image the model cannot be given. Like the PDF
 * notes (`lib/ai/pdf-attachments.ts`): the image of the current user message
 * asks the model to tell the user, an earlier one is a neutral placeholder so
 * the warning is not repeated every turn. The text is a pure function of the
 * part and the reason, so the prompt cache prefix stays stable.
 */
export const buildImageNote = (
  part: FilePart,
  isCurrentUserMessage: boolean,
  reason: NoteReason
): TextPart => {
  const name = nameOf(part);
  if (isUnreadable(reason)) {
    return {
      type: "text",
      text: isCurrentUserMessage
        ? `[Image${name} was not passed to you: it could not be read. Tell ` +
          "the user you could not see it and suggest sending it again in " +
          "another format.]"
        : `[Image${name} omitted: it could not be read]`,
    };
  }
  return {
    type: "text",
    text: isCurrentUserMessage
      ? `[Image${name} was not passed to you: it is too large for this ` +
        "model to read. Tell the user you could not see it and suggest " +
        "sending a smaller image or a screenshot of the part that matters.]"
      : `[Image${name} omitted: too large for this model to read]`,
  };
};
