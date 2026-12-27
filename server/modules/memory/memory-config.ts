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

/** A chat is read after this much silence. */
export const PASS_DELAY_MS = 30 * 60_000;
/** A pass holds its memory this long; no shorter than the cron function. */
export const LEASE_MS = 5 * 60_000;
/** Waits after the 1st to 4th failure; after the 5th the chat is given up. */
export const RETRY_DELAYS_MS = [10, 20, 40, 80].map(
  (minutes) => minutes * 60_000
);
export const PASSES_PER_USER_PER_DAY = 30;
/** Retry when the daily limit cannot be checked: nobody waits for a pass. */
export const LIMITER_RETRY_MS = 60 * 60_000;
/** Due chats of a user with the flag off, or unreadable, wait this long. */
export const FLAG_OFF_DELAY_MS = 6 * 60 * 60_000;

/** One extraction: a slow model may not hold up the other passes. */
export const MODEL_CALL_TIMEOUT_MS = 60_000;
export const MODEL_MAX_OUTPUT_TOKENS = 4000;

export const CLAIMED_MEMORIES_PER_RUN = 100;
export const CONCURRENT_PASSES = 5;
/** No pass starts later than this into a cron run. */
export const PASS_START_DEADLINE_MS = 240_000;
/** A model call still running by then is aborted: the function lives 300 s. */
export const RUN_DEADLINE_MS = 270_000;

/** Rows of new messages one pass loads; the rest waits for the next one. */
export const PASS_MESSAGE_LIMIT = 200;
/** Rows before the mark to find the context messages in: some have no text. */
export const CONTEXT_ROW_LIMIT = 10;

/**
 * How long a chat keeps the facts it answers with, counted from its last turn.
 * A provider's prompt cache may live longer (Gemini up to 24 h, DeepSeek, xAI
 * and Moonshot up to 1 h, `docs/ops/prompt-cache.md`), so a turn after a longer
 * pause can pay for reading new facts once; in exchange they reach the chat.
 */
export const SNAPSHOT_TTL_SECONDS = 30 * 60;
/** The longest a turn waits for one Redis call of the snapshot. */
export const SNAPSHOT_REDIS_TIMEOUT_MS = 500;
