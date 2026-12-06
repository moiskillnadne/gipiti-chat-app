import type { Output } from "ai";

/**
 * Plain-text output spec for `streamText` that keeps memory linear.
 *
 * In `ai` before 6.0.150 the default text output copies the whole answer so far into every text
 * delta (`partialOutput`), and an unread `tee()` branch keeps all the copies until the turn
 * ends. Memory grows with the square of the answer length: 60k chars took 700 MB, and answers
 * of about 165k chars crashed production with a heap OOM. This spec publishes a number
 * (`text.length`) instead of a copy. It changes on every non-empty delta, so the library emits
 * each delta exactly as before. The model still gets `responseFormat: undefined`.
 *
 * Remove it only once `ai` is at 6.0.150 or later.
 */
export const leanTextOutput: Output.Output<string, number, never> = {
  name: "text",
  responseFormat: Promise.resolve(undefined),
  parseCompleteOutput: ({ text }) => Promise.resolve(text),
  parsePartialOutput: ({ text }) => Promise.resolve({ partial: text.length }),
  createElementStreamTransform: (): undefined => {
    // Text output has no element stream.
  },
};
