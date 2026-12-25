import type { ProjectFileDto } from "@/client/shared/api/types";
import { getFileExtensionBadge } from "@/lib/attachments/attachment-display";

/** The server's `MAX_PROJECT_TEXT_CHARS`; a test keeps the two equal. */
export const PROJECT_TEXT_CAPACITY_CHARS = 1_000_000;

/** What the picker offers; the server refuses anything else. */
export const PROJECT_FILE_ACCEPT =
  ".pdf,.docx,.txt,.md,.csv,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,text/csv";

/**
 * How long after it was added a file that is not read counts as being read
 * now. The server reads a new file at once and gives up after 40 seconds.
 */
export const PROCESSING_WINDOW_MS = 90_000;

export type FileTextState =
  | "ready"
  | "processing"
  | "unread"
  | "no_text"
  | "unsupported"
  | "failed";

const SETTLED_STATES = ["ready", "no_text", "unsupported", "failed"] as const;

/**
 * The API says `pending` both for a file being read and for an old one nobody
 * has read yet (that happens at the first chat turn): the age tells them apart.
 * `addedAt` is this browser's time of the upload, which no clock skew touches.
 */
export const getFileTextState = (
  file: ProjectFileDto,
  now: number,
  addedAt?: number
): FileTextState => {
  // The wire value is an open set: an unknown one reads like `pending`.
  const settled = SETTLED_STATES.find((state) => state === file.textStatus);
  if (settled) {
    return settled;
  }

  return now - (addedAt ?? Date.parse(file.createdAt)) < PROCESSING_WINDOW_MS
    ? "processing"
    : "unread";
};

export const hasProcessingFile = (
  files: readonly ProjectFileDto[],
  now: number,
  addedAt: ReadonlyMap<string, number>
): boolean =>
  files.some(
    (file) => getFileTextState(file, now, addedAt.get(file.id)) === "processing"
  );

/** The share of the project's text room that is taken, in whole percent. */
export const getCapacityPercent = (
  files: readonly ProjectFileDto[]
): number => {
  const chars = files.reduce((sum, file) => sum + file.charCount, 0);
  if (chars <= 0) {
    return 0;
  }
  const percent = Math.round((chars / PROJECT_TEXT_CAPACITY_CHARS) * 100);

  // Something was read: "0%" would say nothing was.
  return Math.min(100, Math.max(1, percent));
};

export type ProjectFileKind = "pdf" | "docx" | "text" | "other";

const TEXT_EXTENSIONS = new Set(["TXT", "MD", "CSV"]);

/** The kind reported to analytics; it says nothing about the file itself. */
export const getProjectFileKind = (
  name: string,
  mediaType: string
): ProjectFileKind => {
  const extension = getFileExtensionBadge(name);
  if (extension === "PDF" || mediaType === "application/pdf") {
    return "pdf";
  }
  if (extension === "DOCX") {
    return "docx";
  }

  return (extension && TEXT_EXTENSIONS.has(extension)) ||
    mediaType.startsWith("text/")
    ? "text"
    : "other";
};
