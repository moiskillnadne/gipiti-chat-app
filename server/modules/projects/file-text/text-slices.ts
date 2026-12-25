const isLowSurrogate = (code: number): boolean =>
  code >= 0xdc_00 && code <= 0xdf_ff;

/** `index`, moved back by one when it would cut a character in two. */
const atCharacterStart = (text: string, index: number): number =>
  index > 0 && isLowSurrogate(text.charCodeAt(index)) ? index - 1 : index;

/** `text.slice` that never leaves half of a surrogate pair. */
export const sliceText = (text: string, start: number, end: number): string =>
  text.slice(atCharacterStart(text, start), atCharacterStart(text, end));
