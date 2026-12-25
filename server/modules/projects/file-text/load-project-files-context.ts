import "server-only";

import {
  getProjectFileEntries,
  getProjectFileTexts,
  type ProjectFileEntry,
} from "@/server/modules/projects/queries/project-file-texts";
import {
  buildFilesBlock,
  filesNeedingText,
  selectFilesLayout,
} from "./build-files-block";
import {
  MAX_INLINE_TEXT_CHARS,
  MAX_PROJECT_FILES,
  TURN_EXTRACTION_BUDGET_MS,
} from "./file-text-limits";
import { numberProjectFiles } from "./number-project-files";
import { extractProjectFileTexts } from "./process-project-file";

const POLL_INTERVAL_MS = 500;

const sleep = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

type ProjectOwner = { projectId: string; userId: string };

/**
 * The files of a project after giving the untried ones up to
 * `TURN_EXTRACTION_BUDGET_MS` in total. What is not read by then goes on in the
 * background (`runAfterResponse`).
 */
const readEntries = async (
  owner: ProjectOwner,
  runAfterResponse: (work: Promise<void>) => void
): Promise<ProjectFileEntry[]> => {
  const deadline = Date.now() + TURN_EXTRACTION_BUDGET_MS;
  let entries = await getProjectFileEntries(owner);
  const due = entries.slice(0, MAX_PROJECT_FILES).filter((file) => file.isDue);
  // Only a file nobody has tried yet is waited for: a file that failed once
  // must not slow the chat down again, so its retry runs on its own.
  const untried = due.filter((file) => file.status === null);
  const retries = due.filter((file) => file.status !== null);
  const isBusy = entries.some((file) => file.isInProgress);
  if (retries.length > 0) {
    runAfterResponse(extractProjectFileTexts(retries));
  }
  if (untried.length === 0 && !isBusy) {
    return entries;
  }

  if (untried.length > 0) {
    const work = extractProjectFileTexts(untried);
    runAfterResponse(work);
    await Promise.race([work, sleep(TURN_EXTRACTION_BUDGET_MS)]);
  }
  entries = await getProjectFileEntries(owner);
  // A file another call is reading, such as one attached just now.
  while (
    entries.some((file) => file.isInProgress) &&
    Date.now() + POLL_INTERVAL_MS < deadline
  ) {
    await sleep(POLL_INTERVAL_MS);
    entries = await getProjectFileEntries(owner);
  }
  return entries;
};

/**
 * The files part of a bound chat's project context, or undefined when the
 * project has no files or they cannot be read. Never rejects.
 */
export const loadProjectFilesContext = async ({
  projectId,
  userId,
  hasTools,
  runAfterResponse,
}: ProjectOwner & {
  hasTools: boolean;
  runAfterResponse: (work: Promise<void>) => void;
}): Promise<string | undefined> => {
  try {
    const owner = { projectId, userId };
    const files = numberProjectFiles(
      await readEntries(owner, runAfterResponse)
    );
    const layout = selectFilesLayout(files, hasTools);
    const texts = await getProjectFileTexts({
      ...owner,
      fileIds: filesNeedingText(files, layout),
      maxChars: MAX_INLINE_TEXT_CHARS,
    });
    return buildFilesBlock({ files, layout, texts });
  } catch (error) {
    console.error("[project-files] context not loaded", {
      projectId,
      error: error instanceof Error ? error.name : typeof error,
    });
    return;
  }
};
