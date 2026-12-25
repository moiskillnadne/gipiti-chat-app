import "server-only";

import {
  claimFileExtraction,
  saveFileText,
} from "@/server/modules/projects/queries/project-file-texts";
import { fetchAttachmentBytes } from "@/server/modules/uploads/attachment-fetch-policy";
import { extractFileText } from "./extract-file-text";
import { DOC_MIME_TYPE } from "./file-text-limits";

/** The largest project file a route accepts. */
const MAX_PROJECT_FILE_BYTES = 25 * 1024 * 1024;
/** The whole work on one file, download included. */
const EXTRACTION_TIMEOUT_MS = 60_000;

export type ExtractionSource = {
  id: string;
  mimeType: string;
  blobUrl: string;
};

class ExtractionTimeoutError extends Error {
  constructor() {
    super(`No text in ${EXTRACTION_TIMEOUT_MS} ms`);
    this.name = "ExtractionTimeoutError";
  }
}

const withDeadline = async <Value>(work: Promise<Value>): Promise<Value> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new ExtractionTimeoutError()),
      EXTRACTION_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
};

const readFile = async (file: ExtractionSource) => {
  if (file.mimeType === DOC_MIME_TYPE) {
    return { status: "unsupported" as const };
  }
  const bytes = await fetchAttachmentBytes(file.blobUrl, {
    maxBytes: MAX_PROJECT_FILE_BYTES,
  });
  return await extractFileText({ bytes, mimeType: file.mimeType });
};

/**
 * Only the kind of an error is logged: a parser's message can quote the file,
 * and a database error carries the query's values, the text among them.
 */
const logFailure = (stage: string, fileId: string, error: unknown): void => {
  console.warn(`[project-files] ${stage} failed`, {
    fileId,
    error: error instanceof Error ? error.name : typeof error,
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
    const outcome = await withDeadline(readFile(file));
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
