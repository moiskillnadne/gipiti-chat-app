/**
 * The text of one dictation as the gateway streams it.
 *
 * - `delta`: text that has just been settled, appended to what settled before.
 * - `partial`: the current unsettled tail that follows the settled text. It may
 *   start in the middle of a word.
 * - `final`: the whole text of the session; it replaces everything.
 */
export type VoiceTranscript = {
  /** Settled text (shown in ink). */
  committed: string;
  /** Unsettled tail, may still change (shown in grey). */
  interim: string;
};

export type VoiceTranscriptEvent =
  | { type: "delta"; delta: string }
  | { type: "partial"; text: string }
  | { type: "final"; text: string };

export const EMPTY_VOICE_TRANSCRIPT: VoiceTranscript = {
  committed: "",
  interim: "",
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
        committed: `${transcript.committed}${event.delta}`,
        interim: "",
      };
    case "partial":
      return { ...transcript, interim: event.text };
    case "final":
      return { committed: event.text, interim: "" };
    default:
      return transcript;
  }
};

/** What the composer shows while dictating: settled text, then the tail. */
export const getVoiceTranscriptText = (transcript: VoiceTranscript): string =>
  `${transcript.committed}${transcript.interim}`;
