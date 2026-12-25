/**
 * The text of one dictation as the gateway streams it.
 *
 * - `delta`: text that has just been settled, appended to what settled before.
 * - `partial`: the current unsettled tail that follows the settled text. It may
 *   start in the middle of a word.
 * - `final`: normally the whole text of the session, which replaces what
 *   settled so far. A model that sends one final per segment is handled too: a
 *   final that does not continue the settled text is a finished segment.
 * - `replace`: the text of the whole recording, transcribed after it ended; it
 *   replaces whatever was streamed.
 */
export type VoiceTranscript = {
  /** Segments already closed by a per-segment `final` (shown in ink). */
  finalized: string;
  /** Settled text of the current segment (shown in ink). */
  committed: string;
  /** Unsettled tail, may still change (shown in grey). */
  interim: string;
};

export type VoiceTranscriptEvent =
  | { type: "delta"; delta: string }
  | { type: "partial"; text: string }
  | { type: "final"; text: string }
  | { type: "replace"; text: string };

export const EMPTY_VOICE_TRANSCRIPT: VoiceTranscript = {
  finalized: "",
  committed: "",
  interim: "",
};

const WHITESPACE_RUN = /\s+/g;
const normalizeWhitespace = (text: string): string =>
  text.replace(WHITESPACE_RUN, " ").trim();

const PUNCTUATION = /[^\p{L}\p{N}\s]/gu;

/** For comparing only: case, punctuation and spacing differences do not count. */
const normalizeForComparison = (text: string): string =>
  normalizeWhitespace(text.toLowerCase().replace(PUNCTUATION, ""));

const TRAILING_WHITESPACE = /\s$/;
const LEADING_WHITESPACE = /^\s/;

/** Joins two pieces of text with a space unless a blank is already there. */
const joinWithSpace = (head: string, tail: string): string => {
  if (head.length === 0 || tail.length === 0) {
    return `${head}${tail}`;
  }
  const hasBlank =
    TRAILING_WHITESPACE.test(head) || LEADING_WHITESPACE.test(tail);

  return hasBlank ? `${head}${tail}` : `${head} ${tail}`;
};

/** All the settled text: closed segments, then the current one. */
export const getVoiceCommittedText = (transcript: VoiceTranscript): string =>
  joinWithSpace(transcript.finalized, transcript.committed);

const applyFinal = (
  transcript: VoiceTranscript,
  finalText: string
): VoiceTranscript => {
  const settled = getVoiceCommittedText(transcript);
  const isWholeSession =
    settled.length === 0 ||
    normalizeForComparison(finalText).startsWith(
      normalizeForComparison(settled)
    );
  if (isWholeSession) {
    // The text of the whole session (the usual case): it replaces everything.
    return { finalized: finalText, committed: "", interim: "" };
  }

  // A final per segment: it closes the segment that was being spoken.
  return {
    finalized: joinWithSpace(transcript.finalized, finalText),
    committed: "",
    interim: "",
  };
};

/**
 * A `delta` clears the interim text: the old partial covered the words that
 * have just settled, and the next partial (it arrives in the same tick) refills
 * it with what follows.
 */
export const reduceVoiceTranscript = (
  transcript: VoiceTranscript,
  event: VoiceTranscriptEvent
): VoiceTranscript => {
  switch (event.type) {
    case "delta":
      return {
        ...transcript,
        committed: `${transcript.committed}${event.delta}`,
        interim: "",
      };
    case "partial":
      return { ...transcript, interim: event.text };
    case "final":
      return applyFinal(transcript, event.text);
    case "replace":
      return { finalized: event.text, committed: "", interim: "" };
    default:
      return transcript;
  }
};

/** What the composer shows while dictating: settled text, then the tail. */
export const getVoiceTranscriptText = (transcript: VoiceTranscript): string =>
  `${getVoiceCommittedText(transcript)}${transcript.interim}`;
