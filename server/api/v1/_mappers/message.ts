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
import { replaceBalanceNotice } from "@/server/api/v1/_mappers/message-balance-notice";
import {
  isDataPartType,
  toDataPart,
} from "@/server/api/v1/_mappers/message-data-part";
import {
  type ActionStates,
  toToolPart,
} from "@/server/api/v1/_mappers/message-tool-part";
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
} from "@/server/api/v1/_schemas/message";

type Fields = Record<string, unknown>;

/** `null` drops the part: the website shows nothing of it. */
type PartResult = MessagePartDto | null;

type MessageContext = {
  role: string;
  imageUrls: readonly string[];
  actionStates: ActionStates;
};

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
  // What the screen cuts from an answer: reasoning written as tags, a
  // repeated picture. A user's own text comes back whole.
  const text =
    role === "assistant"
      ? hideRepeatedImages(
          hideReasoning(written.replace("<has_function_call>", "")),
          imageUrls,
          { isWriting: false }
        )
      : written;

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
    // A turn that sends the file again must carry `name`.
    name: readName(part.name) ?? readName(part.filename),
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
  if (isDataPartType(type)) {
    return toDataPart(part, type) ?? toUnknown(type);
  }
  if (type.startsWith("tool-")) {
    const toolPart = toToolPart(part, context.actionStates);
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

export const toMessageDto = (
  row: StoredMessage,
  /** The states of the actions the page's parts name. */
  actionStates: ActionStates = new Map()
): MessageDto => {
  const isList = Array.isArray(row.parts);
  const parts = replaceBalanceNotice(readList(row.parts), row);
  const context = {
    role: row.role,
    imageUrls: getImageUrls(parts),
    actionStates,
  };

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
