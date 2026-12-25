import "server-only";

import { after } from "next/server";

import {
  type ExtractionSource,
  extractProjectFileText,
} from "@/server/modules/projects/file-text/process-project-file";

/**
 * Reads the text of a file just added to a project, once the response is sent.
 * A file this misses is read at the next turn of a chat of the project.
 */
export const scheduleProjectFileText = (file: ExtractionSource): void => {
  try {
    after(() => extractProjectFileText(file));
  } catch (error) {
    console.warn("[project-files] could not schedule the extraction", {
      fileId: file.id,
      error,
    });
  }
};
