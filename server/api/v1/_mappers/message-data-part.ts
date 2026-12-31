/** The `data-*` parts of a message: media cards and the mark of a stop. */
import { toRecord } from "@/lib/messages/answer-steps/read-value";
import {
  compact,
  readCount,
  readName,
  readString,
  readWebAddress,
} from "@/server/api/v1/_mappers/message-values";
import type {
  MessagePartDto,
  PartDataDto,
} from "@/server/api/v1/_schemas/message";

type Fields = Record<string, unknown>;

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

const toNoticeData = (data: Fields): PartDataDto | null => {
  const kind = readName(data.kind);

  return kind
    ? { kind, isEmailBonusOffered: data.isEmailBonusOffered === true }
    : null;
};

const DATA_READERS: Record<string, (data: Fields) => PartDataDto | null> = {
  "data-mediaGeneration": toMediaData,
  "data-imageGenerationFinish": toImageFinishData,
  "data-videoGenerationFinish": toVideoFinishData,
  "data-interrupted": toInterruptedData,
  "data-balanceNotice": toNoticeData,
};

/** True for a `data-*` type the app is told about. */
export const isDataPartType = (type: string): boolean =>
  Object.hasOwn(DATA_READERS, type);

/** Null when the card cannot be read. */
export const toDataPart = (
  part: Fields,
  type: string
): MessagePartDto | null => {
  const data = DATA_READERS[type](toRecord(part.data));

  return data ? compact({ type, id: readName(part.id), data }) : null;
};
