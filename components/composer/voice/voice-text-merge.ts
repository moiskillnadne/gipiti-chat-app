import {
  getVoiceCommittedText,
  type VoiceTranscript,
} from "./voice-transcript";

/** The part of the composer text a dictation replaces (a caret when `start === end`). */
export type VoiceInsertionPoint = {
  start: number;
  end: number;
};

/** The composer text split around the dictated text, for the live overlay. */
export type VoiceTextSegments = {
  /** Text before the dictation and the space that joins them, ink. */
  inkBefore: string;
  /** The settled dictated words, ink. */
  committed: string;
  /** The unsettled tail, grey. */
  interim: string;
  /** The joining space and the text after the dictation, ink. */
  inkAfter: string;
};

export type VoiceMergeResult = {
  value: string;
  /** Where the caret goes: right after the dictated text. */
  caret: number;
  segments: VoiceTextSegments;
};

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

/**
 * Where the dictation goes: the caret or selection of the textarea when it has
 * focus, the end of the text otherwise.
 */
export const captureVoiceInsertionPoint = (
  textValue: string,
  selection: { start: number; end: number } | null
): VoiceInsertionPoint => {
  if (!selection) {
    return { start: textValue.length, end: textValue.length };
  }
  const start = clamp(selection.start, 0, textValue.length);
  const end = clamp(selection.end, start, textValue.length);

  return { start, end };
};

const TRAILING_WHITESPACE = /\s$/;
const LEADING_WHITESPACE = /^\s/;
const endsWithWhitespace = (text: string): boolean =>
  TRAILING_WHITESPACE.test(text);
const startsWithWhitespace = (text: string): boolean =>
  LEADING_WHITESPACE.test(text);

/**
 * Puts the dictated text into `originalValue` at `insertion`, with a space at
 * each seam that would otherwise glue two words together. Pure: the original
 * stays untouched, so cancelling a dictation just keeps showing it.
 *
 * `insertion` is null when the original text has changed since it was
 * captured (a stale position); the dictation then goes to the end.
 */
export const mergeVoiceText = ({
  originalValue,
  insertion,
  transcript,
}: {
  originalValue: string;
  insertion: VoiceInsertionPoint | null;
  transcript: VoiceTranscript;
}): VoiceMergeResult => {
  const point = insertion ?? captureVoiceInsertionPoint(originalValue, null);
  const before = originalValue.slice(0, point.start);
  const after = originalValue.slice(point.end);

  // Leading blanks of the dictation belong to the seam, not to the text.
  const committed = getVoiceCommittedText(transcript).trimStart();
  const interim =
    committed.length === 0
      ? transcript.interim.trimStart()
      : transcript.interim;
  const dictated = `${committed}${interim}`;

  if (dictated.length === 0) {
    return {
      value: `${before}${after}`,
      caret: before.length,
      segments: {
        inkBefore: before,
        committed: "",
        interim: "",
        inkAfter: after,
      },
    };
  }

  const leadingSpace =
    before.length > 0 && !endsWithWhitespace(before) ? " " : "";
  const trailingSpace =
    after.length > 0 &&
    !(endsWithWhitespace(dictated) || startsWithWhitespace(after))
      ? " "
      : "";
  const inkBefore = `${before}${leadingSpace}`;

  return {
    value: `${inkBefore}${dictated}${trailingSpace}${after}`,
    caret: inkBefore.length + dictated.length,
    segments: {
      inkBefore,
      committed,
      interim,
      inkAfter: `${trailingSpace}${after}`,
    },
  };
};

/**
 * Puts the finished dictation into `currentValue`: at the caret captured when it
 * began if the text is still the one it was taken from, at the end otherwise
 * (a position is only valid for the text it was taken from). `currentValue` is
 * the composer's text, or the saved draft when the composer is gone.
 */
export const mergeVoiceResult = ({
  currentValue,
  startValue,
  insertion,
  text,
}: {
  currentValue: string;
  startValue: string;
  insertion: VoiceInsertionPoint;
  text: string;
}): VoiceMergeResult =>
  mergeVoiceText({
    originalValue: currentValue,
    insertion: currentValue === startValue ? insertion : null,
    transcript: { finalized: "", committed: text.trim(), interim: "" },
  });
