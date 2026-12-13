import type { FilePart, ModelMessage } from "ai";

import { buildImageDataPart } from "@/lib/ai/image-file-part";

import type { FitVerdict } from "./image-fit-cache";
import { buildImageNote } from "./image-notes";

const PDF_MEDIA_TYPE = "application/pdf";

export const isImagePart = (part: FilePart): boolean =>
  part.mediaType === "image" || part.mediaType.startsWith("image/");

export const toImageUrl = (part: FilePart): URL | null => {
  if (!isImagePart(part)) {
    return null;
  }
  const { data } = part;
  if (data instanceof URL) {
    return data;
  }
  if (typeof data === "string") {
    try {
      const parsed = new URL(data);
      return parsed.protocol === "https:" || parsed.protocol === "http:"
        ? parsed
        : null;
    } catch {
      return null;
    }
  }
  if (typeof data === "object" && data !== null && "type" in data) {
    return data.type === "url" ? data.url : null;
  }
  return null;
};

export const fileParts = (messages: ModelMessage[]): FilePart[] =>
  messages.flatMap((message) =>
    (message.role === "user" || message.role === "assistant") &&
    Array.isArray(message.content)
      ? (message.content as Array<{ type: string }>).filter(
          (part): part is FilePart => part.type === "file"
        )
      : []
  );

/** Images (inline ones too) and PDFs all count towards Anthropic's 20-block rule. */
export const countImageBlocks = (messages: ModelMessage[]): number =>
  fileParts(messages).filter(
    (part) => isImagePart(part) || part.mediaType === PDF_MEDIA_TYPE
  ).length;

const replaceFilePart = (
  part: FilePart,
  verdict: FitVerdict,
  isCurrentUserMessage: boolean
): FilePart | ReturnType<typeof buildImageNote> => {
  if (verdict.kind === "note") {
    return buildImageNote(part, isCurrentUserMessage, verdict.reason);
  }
  if (verdict.kind !== "fitted") {
    return part;
  }
  return {
    ...buildImageDataPart(verdict.bytes, verdict.mediaType),
    ...(part.filename === undefined ? {} : { filename: part.filename }),
    ...(part.providerOptions === undefined
      ? {}
      : { providerOptions: part.providerOptions }),
  };
};

/** Applies the verdicts that are known; every other part keeps its URL. */
export const applyVerdicts = (
  messages: ModelMessage[],
  verdicts: Map<string, FitVerdict>
): ModelMessage[] => {
  let hasChanged = false;
  const next = messages.map((message, index): ModelMessage => {
    if (
      (message.role !== "user" && message.role !== "assistant") ||
      !Array.isArray(message.content)
    ) {
      return message;
    }
    const isCurrentUserMessage =
      index === messages.length - 1 && message.role === "user";
    let isMessageChanged = false;
    const content = (message.content as Array<{ type: string }>).map((part) => {
      const url = part.type === "file" ? toImageUrl(part as FilePart) : null;
      const verdict = url ? verdicts.get(url.href) : undefined;
      if (!verdict || verdict.kind === "fits") {
        return part;
      }
      isMessageChanged = true;
      return replaceFilePart(part as FilePart, verdict, isCurrentUserMessage);
    });
    if (!isMessageChanged) {
      return message;
    }
    hasChanged = true;
    return { ...message, content } as ModelMessage;
  });
  return hasChanged ? next : messages;
};
