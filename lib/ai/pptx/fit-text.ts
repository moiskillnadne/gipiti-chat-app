/**
 * Estimates how text fills a box on a slide. PowerPoint does not shrink text
 * by itself until the user edits it, so the size is chosen here. The estimate
 * errs on the side of more lines. Nothing is ever dropped or cut: what does
 * not fit goes to the next page.
 */

/** Average glyph width of Arial with Cyrillic text, in em. */
const GLYPH_WIDTH_EM = 0.55;
const UPPERCASE_GLYPH_WIDTH_EM = 0.68;
const LINE_HEIGHT = 1.2;
/** Space after a paragraph, as a share of the font size. */
export const PARAGRAPH_SPACING = 0.4;

const POINTS_PER_INCH = 72;
const FONT_SIZE_STEP = 2;
const UPPERCASE_LETTER = /\p{Lu}/u;
const WHITESPACE = /\s+/;
const LINE_BREAK = /\r\n|\r|\n/;

/** How a template sets paragraphs apart; ours when not said. */
export type Spacing = {
  /** A multiple of the usual line height. */
  line: number;
  /** A line height that does not follow the font size, in points. */
  linePoints?: number;
  /** Space around a paragraph: a share of the font size, and points. */
  share: number;
  points: number;
};

export const DEFAULT_SPACING: Spacing = {
  line: 1,
  share: PARAGRAPH_SPACING,
  points: 0,
};

export type TextBox = {
  /** Width available to the text itself, in inches. */
  width: number;
  height: number;
  spacing?: Spacing;
};

export type FontRange = { max: number; min: number };

export type FittedPages = { fontSize: number; pages: string[][] };

const glyphWidthEm = (character: string): number =>
  UPPERCASE_LETTER.test(character) ? UPPERCASE_GLYPH_WIDTH_EM : GLYPH_WIDTH_EM;

export const widthInEm = (text: string): number =>
  Array.from(text).reduce(
    (total, character) => total + glyphWidthEm(character),
    0
  );

const toWords = (text: string): string[] =>
  text.split(WHITESPACE).filter((word) => word.length > 0);

const countLineWraps = (line: string, lineEm: number): number => {
  let lines = 1;
  let usedEm = 0;
  for (const word of toWords(line)) {
    const wordEm = widthInEm(word);
    const neededEm = usedEm === 0 ? wordEm : usedEm + GLYPH_WIDTH_EM + wordEm;
    if (neededEm <= lineEm) {
      usedEm = neededEm;
      continue;
    }
    if (usedEm > 0) {
      lines += 1;
    }
    // A word wider than the line (a URL) is broken across lines.
    const wordLines = Math.max(1, Math.ceil(wordEm / lineEm));
    lines += wordLines - 1;
    usedEm = wordEm - (wordLines - 1) * lineEm;
  }
  return lines;
};

/** A word wider than the line is broken in the middle of it. */
export const hasBrokenWord = (
  texts: string[],
  width: number,
  fontSize: number
): boolean => {
  const lineEm = (width * POINTS_PER_INCH) / fontSize;
  return texts.some((text) =>
    toWords(text).some((word) => widthInEm(word) > lineEm)
  );
};

/** Lines a text takes after word wrapping, its own line breaks included. */
export const countWrappedLines = (
  text: string,
  width: number,
  fontSize: number
): number => {
  const lineEm = (width * POINTS_PER_INCH) / fontSize;
  return text
    .split(LINE_BREAK)
    .reduce((total, line) => total + countLineWraps(line, lineEm), 0);
};

export const lineHeightInches = (fontSize: number): number =>
  (fontSize * LINE_HEIGHT) / POINTS_PER_INCH;

const lineOf = (fontSize: number, { line, linePoints }: Spacing): number =>
  linePoints === undefined
    ? lineHeightInches(fontSize) * line
    : linePoints / POINTS_PER_INCH;

const gapOf = (fontSize: number, { share, points }: Spacing): number =>
  (fontSize * share + points) / POINTS_PER_INCH;

const paragraphHeight = (
  text: string,
  width: number,
  fontSize: number,
  spacing: Spacing = DEFAULT_SPACING
): number =>
  countWrappedLines(text, width, fontSize) * lineOf(fontSize, spacing) +
  gapOf(fontSize, spacing);

/** Estimated height of paragraphs stacked in a box of this width, in inches. */
export const estimateHeight = (
  items: string[],
  width: number,
  fontSize: number,
  spacing?: Spacing
): number =>
  items.reduce(
    (height, item) => height + paragraphHeight(item, width, fontSize, spacing),
    0
  );

export const fitsBox = (
  text: string,
  { width, height, spacing }: TextBox,
  fontSize: number
): boolean => paragraphHeight(text, width, fontSize, spacing) <= height;

/** The largest size in the range at which every list fits its box, else null. */
export const findFittingSize = (
  lists: string[][],
  box: TextBox,
  { max, min }: FontRange
): number | null => {
  for (let size = max; size >= min; size -= FONT_SIZE_STEP) {
    const isFitting = lists.every(
      (items) =>
        estimateHeight(items, box.width, size, box.spacing) <= box.height
    );
    if (isFitting) {
      return size;
    }
  }
  return null;
};

/** Size for a single text such as a title; the smallest one when none fits. */
export const fitFontSize = (
  text: string,
  box: TextBox,
  range: FontRange
): number => findFittingSize([[text]], box, range) ?? range.min;

/** Longest prefix of an unbroken word that fits the box, at least one glyph. */
const takeFittingPrefix = (
  word: string,
  { width, height, spacing = DEFAULT_SPACING }: TextBox,
  fontSize: number
): number => {
  const lineCount = Math.floor(
    (height - gapOf(fontSize, spacing)) / lineOf(fontSize, spacing)
  );
  const availableEm =
    (Math.max(1, lineCount) * width * POINTS_PER_INCH) / fontSize;
  let usedEm = 0;
  let length = 0;
  for (const character of word) {
    usedEm += glyphWidthEm(character);
    if (length > 0 && usedEm > availableEm) {
      break;
    }
    length += character.length;
  }
  return length;
};

type Token = { word: string; separator: string };

/** Words with what stood before each: a space or the line breaks. */
const toTokens = (text: string): Token[] => {
  const tokens: Token[] = [];
  let breaks = "";
  for (const line of text.split(LINE_BREAK)) {
    for (const [index, word] of toWords(line).entries()) {
      tokens.push({ word, separator: index === 0 ? breaks : " " });
      breaks = "";
    }
    breaks += "\n";
  }
  return tokens;
};

const appendTokens = (
  text: string,
  tokens: Token[],
  from: number,
  count: number
): string => {
  let joined = text;
  for (let index = from; index < from + count; index += 1) {
    const { word, separator } = tokens[index];
    joined = joined ? `${joined}${separator}${word}` : word;
  }
  return joined;
};

/**
 * How many of the tokens from `from` still fit after `current`. The height only
 * grows with every word, so the count is found in a few probes: measuring
 * after each word would take quadratic time on a very long text.
 */
const countFittingTokens = (
  { current, tokens, from }: { current: string; tokens: Token[]; from: number },
  box: TextBox,
  fontSize: number
): number => {
  const fitsWith = (length: number): boolean =>
    from + length <= tokens.length &&
    fitsBox(appendTokens(current, tokens, from, length), box, fontSize);
  let count = 0;
  let step = 1;
  while (fitsWith(count + step)) {
    count += step;
    step *= 2;
  }
  while (step > 1) {
    step /= 2;
    if (fitsWith(count + step)) {
      count += step;
    }
  }
  return count;
};

/**
 * Cut a text that is taller than the box into pieces that each fit, at word
 * boundaries and keeping line breaks; only a word that alone overfills the box
 * is cut inside. Stops at `maxChunks`: each piece takes a page of its own, so
 * that many already tell there are too many, and the work stays bounded.
 */
export const splitLongText = (
  text: string,
  box: TextBox,
  fontSize: number,
  maxChunks = Number.POSITIVE_INFINITY
): string[] => {
  if (fitsBox(text, box, fontSize)) {
    return [text];
  }
  const tokens = toTokens(text);
  const chunks: string[] = [];
  let current = "";
  let next = 0;
  while (next < tokens.length && chunks.length < maxChunks) {
    const count = countFittingTokens(
      { current, tokens, from: next },
      box,
      fontSize
    );
    current = appendTokens(current, tokens, next, count);
    next += count;
    if (next === tokens.length) {
      break;
    }
    // The next word does not fit: it starts a piece of its own.
    if (current) {
      chunks.push(current);
    }
    let rest = tokens[next].word;
    next += 1;
    while (chunks.length < maxChunks) {
      // Never zero, so the loop ends even for a box lower than one line.
      const length = takeFittingPrefix(rest, box, fontSize);
      // A rest twice the prefix cannot fit; measuring it would take long.
      const isFitting =
        rest.length <= 2 * length && fitsBox(rest, box, fontSize);
      if (isFitting || length >= rest.length) {
        break;
      }
      chunks.push(rest.slice(0, length));
      rest = rest.slice(length);
    }
    current = rest;
  }
  if (current && chunks.length < maxChunks) {
    chunks.push(current);
  }
  return chunks;
};

/** Stops after `maxPages` + 1 pages: enough to tell that there are too many. */
const paginate = (
  items: string[],
  box: TextBox,
  fontSize: number,
  maxPages: number
): string[][] => {
  const pages: string[][] = [];
  let page: string[] = [];
  let usedHeight = 0;
  for (const item of items.flatMap((entry) =>
    splitLongText(entry, box, fontSize, maxPages + 1)
  )) {
    const height = paragraphHeight(item, box.width, fontSize, box.spacing);
    if (page.length > 0 && usedHeight + height > box.height) {
      pages.push(page);
      page = [];
      usedHeight = 0;
      if (pages.length > maxPages) {
        return pages;
      }
    }
    page.push(item);
    usedHeight += height;
  }
  pages.push(page);
  return pages;
};

/**
 * One font size and the pages of every list shown side by side. All lists
 * continue together: a shorter one gets empty pages.
 */
export const fitColumns = (
  columns: string[][],
  box: TextBox,
  range: FontRange,
  maxPages = Number.POSITIVE_INFINITY
): { fontSize: number; pages: string[][][] } => {
  const fittingSize = findFittingSize(columns, box, range);
  const fontSize = fittingSize ?? range.min;
  const paged = columns.map((items) =>
    fittingSize === null ? paginate(items, box, fontSize, maxPages) : [items]
  );
  const pageCount = Math.max(...paged.map((pages) => pages.length));
  return {
    fontSize,
    pages: Array.from({ length: pageCount }, (_, index) =>
      paged.map((pages) => pages[index] ?? [])
    ),
  };
};

/** A single bullet list: see `fitColumns`. */
export const fitBullets = (
  items: string[],
  box: TextBox,
  range: FontRange,
  maxPages?: number
): FittedPages => {
  const { fontSize, pages } = fitColumns([items], box, range, maxPages);
  return { fontSize, pages: pages.map(([page]) => page) };
};
