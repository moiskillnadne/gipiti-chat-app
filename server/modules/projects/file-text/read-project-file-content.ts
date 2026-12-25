import {
  getProjectFileEntries,
  getProjectFileTexts,
} from "@/server/modules/projects/queries/project-file-texts";
import { MAX_FILE_TEXT_CHARS } from "./file-text-limits";
import { type NumberedFile, numberProjectFiles } from "./number-project-files";
import {
  countPages,
  readPage,
  type SearchPassage,
  searchFileText,
} from "./search-file-text";

export type ReadProjectFileResult =
  | { error: string }
  | {
      fileName: string;
      fileNumber: number;
      totalPages: number;
      page: number;
      content: string;
    }
  | {
      fileName: string;
      fileNumber: number;
      totalPages: number;
      query: string;
      totalMatches: number;
      matches: SearchPassage[];
    };

const foldName = (name: string): string =>
  name.trim().normalize("NFC").toLowerCase();

/** By name first, then by the number the list shows. */
const findFile = (
  files: readonly NumberedFile[],
  file: string
): NumberedFile | undefined =>
  files.find((entry) => foldName(entry.name) === foldName(file)) ??
  files.find((entry) => String(entry.number) === file.trim());

/** One page of a file of the user's project, or the places of a text in it. */
export const readProjectFileContent = async ({
  projectId,
  userId,
  file,
  page = 1,
  query,
}: {
  projectId: string;
  userId: string;
  file: string;
  page?: number;
  query?: string;
}): Promise<ReadProjectFileResult> => {
  const files = numberProjectFiles(
    await getProjectFileEntries({ projectId, userId })
  );
  const found = findFile(files, file);
  if (!found) {
    const list = files.map((entry) => `${entry.number}. ${entry.name}`);
    return {
      error: list.length
        ? `There is no such file. The files of the project:\n${list.join("\n")}`
        : "The project has no files.",
    };
  }
  if (found.unreadable) {
    return {
      error: `The file "${found.name}" cannot be read: ${found.unreadable}.`,
    };
  }

  const texts = await getProjectFileTexts({
    projectId,
    userId,
    fileIds: [found.id],
    maxChars: MAX_FILE_TEXT_CHARS,
  });
  const text = texts.get(found.id) ?? "";
  const described = {
    fileName: found.name,
    fileNumber: found.number,
    totalPages: countPages(text),
  };

  if (query?.trim()) {
    return { ...described, query, ...searchFileText(text, query) };
  }
  if (page > described.totalPages) {
    return {
      error: `The file "${found.name}" has ${described.totalPages} pages.`,
    };
  }
  return { ...described, page, content: readPage(text, page) };
};
