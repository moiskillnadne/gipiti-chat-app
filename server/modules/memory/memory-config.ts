/**
 * The numbers of project memory (docs/plans/2026-12-25-pamyat-proekta.md).
 */

export const MAX_FACTS_PER_PROJECT = 40;
export const MAX_FACT_LENGTH = 240;
/** From this many facts the model is asked to merge close ones. */
export const FACTS_NEAR_LIMIT = 35;

/** A longer user message is shown as its head and tail. */
export const USER_MESSAGE_MAX_CHARS = 4000;
export const USER_MESSAGE_HEAD_CHARS = 3000;
export const USER_MESSAGE_TAIL_CHARS = 1000;

/** An assistant answer is only context for what the user agreed to. */
export const ASSISTANT_MESSAGE_HEAD_CHARS = 800;
export const ASSISTANT_MESSAGE_TAIL_CHARS = 400;

/** Message text one pass may read, the oldest first. */
export const MAX_PASS_CHARS = 40_000;
/** Messages before the mark, shown as context and never a source. */
export const CONTEXT_MESSAGE_COUNT = 2;
/** With less new user text than this no model is called. */
export const MIN_NEW_USER_CHARS = 40;

/** A shorter quote (letters and digits only) proves nothing. */
export const MIN_QUOTE_CHARS = 6;
