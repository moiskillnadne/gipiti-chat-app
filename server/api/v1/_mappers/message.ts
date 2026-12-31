/**
 * A stored message as the app gets it: the names and shape of AI SDK UI
 * message parts, trimmed to what the website's screen shows. Never throws on a
 * stored part: what cannot be read becomes `{ type: "unknown" }`.
 */
import { hideReasoning } from "@/components/elements/hide-reasoning";
import {
  readList,
  readText,
  toRecord,
} from "@/lib/messages/answer-steps/read-value";
import { hideRepeatedImages } from "@/lib/messages/hide-repeated-images";
import { toToolPart } from "@/server/api/v1/_mappers/message-tool-part";
import {
  compact,
  readCount,
  readName,
  readString,
  readWebAddress,
} from "@/server/api/v1/_mappers/message-values";
import type {
  MessageDto,
  MessagePartDto,
  PartDataDto,
} from "@/server/api/v1/_schemas/message";

type Fields = Record<string, unknown>;

/** `null` drops the part: the website shows nothing of it. */
type PartResult = MessagePartDto | null;

type MessageContext = { role: string; imageUrls: readonly string[] };

const MAX_TYPE_LENGTH = 100;

/** Stream bookkeeping and kinds no screen draws. */
const HIDDEN_TYPES = new Set([
  "step-start",
  "source-document",
  "data-usage",
  "data-modelId",
  "data-turnId",
  "data-keepalive",
  "data-resumeState",
  "data-appendMessage",
]);

const toUnknown = (originalType: unknown): MessagePartDto => ({
  type: "unknown",
  originalType: (readString(originalType) ?? "invalid").slice(
    0,
    MAX_TYPE_LENGTH
  ),
});

const toTextPart = (
  part: Fields,
  { role, imageUrls }: MessageContext
): PartResult => {
  const written = readString(part.text);
  if (written === undefined) {
    return toUnknown(part.type);
  }
  // What the screen cuts: reasoning written as tags, a repeated picture.
  const visible = hideReasoning(written.replace("<has_function_call>", ""));
  const text =
    role === "assistant"
      ? hideRepeatedImages(visible, imageUrls, { isWriting: false })
      : visible;

  return text.trim() ? { type: "text", text } : null;
};

const toReasoningPart = (part: Fields): PartResult => {
  const text = readString(part.text);

  return text?.trim() ? { type: "reasoning", text } : null;
};

/** The website draws file parts of the user's messages only. */
const toFilePart = (part: Fields, { role }: MessageContext): PartResult => {
  if (role !== "user") {
    return null;
  }
  const url = readWebAddress(part.url);
  const mediaType = readName(part.mediaType);
  if (!(url && mediaType)) {
    return toUnknown(part.type);
  }

  return compact({
    type: "file",
    url,
    mediaType,
    filename: readName(part.filename) ?? readName(part.name),
    size: Number.isInteger(part.size) ? readCount(part.size) : undefined,
  });
};

const toSourcePart = (part: Fields, { role }: MessageContext): PartResult => {
  if (role !== "assistant") {
    return null;
  }
  const url = readWebAddress(part.url);
  const sourceId = readName(part.sourceId);

  return url && sourceId
    ? compact({
        type: "source-url",
        url,
        sourceId,
        title: readName(part.title),
      })
    : toUnknown(part.type);
};

const toMediaData = (data: Fields): PartDataDto | null => {
  const mediaType = readName(data.mediaType);
  const status = readName(data.status);
  const documentId = readName(data.documentId);
  if (!(mediaType && status && documentId)) {
    return null;
  }

  return compact({
    documentId,
    mediaType,
    status,
    prompt: readString(data.prompt),
    modelId: readName(data.modelId),
    url: readWebAddress(data.url),
    durationSeconds: readCount(data.durationSeconds),
    errorMessage: readName(data.errorMessage),
    aspectRatio: readName(data.aspectRatio),
    generationId: readName(data.generationId),
  });
};

const toImageFinishData = (data: Fields): PartDataDto | null => {
  const imageUrl = readWebAddress(data.imageUrl);

  return imageUrl
    ? compact({
        imageUrl,
        responseId: readName(data.responseId),
        userPrompt: readString(data.userPrompt),
      })
    : null;
};

const toVideoFinishData = (data: Fields): PartDataDto | null => {
  const videoUrl = readWebAddress(data.videoUrl);

  return videoUrl
    ? compact({
        videoUrl,
        responseId: readName(data.responseId),
        userPrompt: readString(data.userPrompt),
        durationSeconds: readCount(data.durationSeconds),
      })
    : null;
};

const toInterruptedData = (data: Fields): PartDataDto => ({
  // As the website reads an old or unknown reason: a stop by the user.
  reason:
    data.reason === "time_limit" || data.reason === "stalled"
      ? data.reason
      : "user",
});

const DATA_READERS: Record<string, (data: Fields) => PartDataDto | null> = {
  "data-mediaGeneration": toMediaData,
  "data-imageGenerationFinish": toImageFinishData,
  "data-videoGenerationFinish": toVideoFinishData,
  "data-interrupted": toInterruptedData,
};

const toDataPart = (part: Fields, type: string): MessagePartDto => {
  const data = DATA_READERS[type](toRecord(part.data));

  return data
    ? compact({ type, id: readName(part.id), data })
    : toUnknown(type);
};

const toPart = (stored: unknown, context: MessageContext): PartResult => {
  const part = toRecord(stored);
  const type = readText(part.type);
  if (!type) {
    return toUnknown(undefined);
  }
  if (HIDDEN_TYPES.has(type)) {
    return null;
  }
  if (type === "text") {
    return toTextPart(part, context);
  }
  if (type === "reasoning") {
    return toReasoningPart(part);
  }
  if (type === "file") {
    return toFilePart(part, context);
  }
  if (type === "source-url") {
    return toSourcePart(part, context);
  }
  if (Object.hasOwn(DATA_READERS, type)) {
    return toDataPart(part, type);
  }
  if (type.startsWith("tool-")) {
    const toolPart = toToolPart(part);
    if (toolPart === "hidden") {
      return null;
    }
    return toolPart === "unknown" ? toUnknown(type) : toolPart;
  }
  return toUnknown(type);
};

/** One part never takes the others, or the page, down with it. */
const toPartSafely = (stored: unknown, context: MessageContext): PartResult => {
  try {
    return toPart(stored, context);
  } catch (error) {
    // No content of the message in the log.
    console.warn("[api-v1] a stored message part was not readable", {
      errorName: error instanceof Error ? error.name : typeof error,
    });
    return toUnknown(undefined);
  }
};

/** The pictures `generateImage` drew, which a text may repeat. */
const getImageUrls = (parts: readonly unknown[]): string[] =>
  parts.flatMap((stored) => {
    const part = toRecord(stored);
    const url = readString(toRecord(part.output).imageUrl);

    return part.type === "tool-generateImage" &&
      part.state === "output-available" &&
      url
      ? [url]
      : [];
  });

/** A message stored before `modelId` had a column may name it in a part. */
const getModelId = (
  modelId: string | null,
  parts: readonly unknown[]
): string | null => {
  if (modelId) {
    return modelId;
  }
  const mark = parts.map(toRecord).find((p) => p.type === "data-modelId");

  return readText(mark?.data);
};

type StoredMessage = {
  id: string;
  role: string;
  parts: unknown;
  createdAt: Date;
  modelId: string | null;
};

export const toMessageDto = (row: StoredMessage): MessageDto => {
  const isList = Array.isArray(row.parts);
  const parts = readList(row.parts);
  const context = { role: row.role, imageUrls: getImageUrls(parts) };

  return {
    id: row.id,
    role: row.role,
    createdAt: row.createdAt.toISOString(),
    modelId: getModelId(row.modelId, parts),
    parts: isList
      ? parts.flatMap((part) => toPartSafely(part, context) ?? [])
      : [toUnknown(undefined)],
  };
};
