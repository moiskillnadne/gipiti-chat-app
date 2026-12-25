/** The old Word format: accepted once, never readable. */
export const DOC_MIME_TYPE = "application/msword";

/** The most files of one project; a further one is not accepted. */
export const MAX_PROJECT_FILES = 50;

/** The most text kept from one file; the rest is cut off. */
export const MAX_FILE_TEXT_CHARS = 300_000;

/** The most text of a project the model can read; later files are left out. */
export const MAX_PROJECT_TEXT_CHARS = 1_000_000;

/** Up to this much readable text goes into the chat whole. */
export const MAX_INLINE_TEXT_CHARS = 30_000;

/** How much of each file the list shows when the texts are not inlined. */
export const FILE_EXCERPT_CHARS = 300;

/** How long a `pending` or `failed` file waits for its next attempt. */
export const EXTRACTION_RETRY_MINUTES = 5;

/** A file is tried this many times, then it stays unread. */
export const MAX_EXTRACTION_ATTEMPTS = 3;

/**
 * The whole work on one file. Short of the 60 s the v1 function lives, so that
 * a file that takes too long is still recorded as failed.
 */
export const EXTRACTION_TIMEOUT_MS = 40_000;

/** The longest a chat turn waits for the files of its project. */
export const TURN_EXTRACTION_BUDGET_MS = 5000;

export const FILE_PAGE_CHARS = 8000;
export const MAX_FILE_READS_PER_TURN = 5;
export const MAX_SEARCH_PASSAGES = 5;
export const SEARCH_PASSAGE_CONTEXT_CHARS = 300;
