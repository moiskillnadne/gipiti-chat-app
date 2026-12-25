import type { ProjectFileEntry } from "@/server/modules/projects/queries/project-file-texts";
import {
  DOC_MIME_TYPE,
  MAX_PROJECT_FILES,
  MAX_PROJECT_TEXT_CHARS,
} from "./file-text-limits";

export type UnreadableReason =
  | "processing"
  | "no_text"
  | "unsupported"
  | "failed"
  | "file_limit"
  | "text_limit";

export type NumberedFile = ProjectFileEntry & {
  /** 1-based, oldest file first: how the model names it. */
  number: number;
  /** Null: the model can read the file. */
  unreadable: UnreadableReason | null;
};

const unreadableByStatus = (
  entry: ProjectFileEntry
): UnreadableReason | null => {
  if (entry.status === "ready") {
    return null;
  }
  if (entry.status === null) {
    return entry.mimeType === DOC_MIME_TYPE ? "unsupported" : "processing";
  }
  return entry.status === "pending" ? "processing" : entry.status;
};

/**
 * Numbers the files and says which the model may read: at most
 * `MAX_PROJECT_FILES`, and `MAX_PROJECT_TEXT_CHARS` of text in file order.
 */
export const numberProjectFiles = (
  entries: readonly ProjectFileEntry[]
): NumberedFile[] => {
  let totalChars = 0;

  return entries.map((entry, index): NumberedFile => {
    const number = index + 1;
    if (number > MAX_PROJECT_FILES) {
      return { ...entry, number, unreadable: "file_limit" };
    }
    const unreadable = unreadableByStatus(entry);
    if (unreadable) {
      return { ...entry, number, unreadable };
    }
    if (totalChars + entry.charCount > MAX_PROJECT_TEXT_CHARS) {
      return { ...entry, number, unreadable: "text_limit" };
    }
    totalChars += entry.charCount;
    return { ...entry, number, unreadable: null };
  });
};
