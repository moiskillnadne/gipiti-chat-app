import "server-only";

import { DocumentParseError } from "@/server/modules/document-parser/parse-in-worker";
import {
  claimFileExtraction,
  saveFileText,
} from "@/server/modules/projects/queries/project-file-texts";
import { fetchAttachmentBytes } from "@/server/modules/uploads/attachment-fetch-policy";
import { extractFileText } from "./extract-file-text";
import { DOC_MIME_TYPE, EXTRACTION_TIMEOUT_MS } from "./file-text-limits";

/** The largest project file a route accepts. */
const MAX_PROJECT_FILE_BYTES = 25 * 1024 * 1024;

export type ExtractionSource = {
  id: string;
  mimeType: string;
  blobUrl: string;
};

const readFile = async (file: ExtractionSource) => {
  if (file.mimeType === DOC_MIME_TYPE) {
    return { status: "unsupported" as const };
  }
  // One deadline for the download, the wait for a parser and the parsing.
  const signal = AbortSignal.timeout(EXTRACTION_TIMEOUT_MS);
  const bytes = await fetchAttachmentBytes(file.blobUrl, {
    maxBytes: MAX_PROJECT_FILE_BYTES,
    signal,
  });
  return await extractFileText({ bytes, mimeType: file.mimeType, signal });
};

/**
 * Only the kind of an error is logged: a parser's message can quote the file,
 * and a database error carries the query's values, the text among them.
 */
const logFailure = (stage: string, fileId: string, error: unknown): void => {
  console.warn(`[project-files] ${stage} failed`, {
    fileId,
    error: error instanceof Error ? error.name : typeof error,
    // An error's name or a fixed word, never the parser's message.
    ...(error instanceof DocumentParseError ? { reason: error.reason } : {}),
  });
};

/**
 * Reads the text of one project file and stores it, unless it is already read
 * or another call is reading it. Never rejects: a broken file ends `failed`.
 */
export const extractProjectFileText = async (
  file: ExtractionSource
): Promise<void> => {
  try {
    if (!(await claimFileExtraction({ fileId: file.id }))) {
      return;
    }
  } catch (error) {
    logFailure("claim", file.id, error);
    return;
  }

  try {
    const outcome = await readFile(file);
    await saveFileText({ fileId: file.id, ...outcome });
  } catch (error) {
    logFailure("extraction", file.id, error);
    try {
      await saveFileText({ fileId: file.id, status: "failed" });
    } catch (saveError) {
      logFailure("saving the failure", file.id, saveError);
    }
  }
};

/** At most this many files are read at once: each is held in memory. */
const EXTRACTION_CONCURRENCY = 3;

export const extractProjectFileTexts = async (
  files: readonly ExtractionSource[]
): Promise<void> => {
  const queue = [...files];
  const work = async (): Promise<void> => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      await extractProjectFileText(file);
    }
  };
  await Promise.all(Array.from({ length: EXTRACTION_CONCURRENCY }, work));
};
