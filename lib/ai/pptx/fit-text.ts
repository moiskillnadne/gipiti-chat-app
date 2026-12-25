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

export type TextBox = {
  /** Width available to the text itself, in inches. */
  width: number;
  height: number;
};

export type FontRange = { max: number; min: number };

export type FittedPages = { fontSize: number; pages: string[][] };

const widthInEm = (text: string): number =>
  Array.from(text).reduce(
    (total, character) =>
      total +
      (UPPERCASE_LETTER.test(character)
        ? UPPERCASE_GLYPH_WIDTH_EM
        : GLYPH_WIDTH_EM),
    0
  );

const toWords = (text: string): string[] =>
  text.split(WHITESPACE).filter((word) => word.length > 0);

/** Lines a paragraph takes after word wrapping. */
export const countWrappedLines = (
  text: string,
  width: number,
  fontSize: number
): number => {
  const lineEm = (width * POINTS_PER_INCH) / fontSize;
  let lines = 1;
  let usedEm = 0;
  for (const word of toWords(text)) {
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

export const lineHeightInches = (fontSize: number): number =>
  (fontSize * LINE_HEIGHT) / POINTS_PER_INCH;

const paragraphHeight = (
  text: string,
  width: number,
  fontSize: number
): number =>
  countWrappedLines(text, width, fontSize) * lineHeightInches(fontSize) +
  (fontSize * PARAGRAPH_SPACING) / POINTS_PER_INCH;

const totalHeight = (
  items: string[],
  width: number,
  fontSize: number
): number =>
  items.reduce(
    (height, item) => height + paragraphHeight(item, width, fontSize),
    0
  );

/** The largest size in the range at which every list fits its box, else null. */
export const findFittingSize = (
  lists: string[][],
  box: TextBox,
  { max, min }: FontRange
): number | null => {
  for (let size = max; size >= min; size -= FONT_SIZE_STEP) {
    const isFitting = lists.every(
      (items) => totalHeight(items, box.width, size) <= box.height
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

/** Longest prefix of `word` that fits the box, at least one character. */
const takeFittingPrefix = (
  word: string,
  box: TextBox,
  fontSize: number
): number => {
  const characters = Array.from(word);
  let low = 1;
  let high = characters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const prefix = characters.slice(0, middle).join("");
    if (paragraphHeight(prefix, box.width, fontSize) <= box.height) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return characters.slice(0, low).join("").length;
};

/**
 * Cut a text that is taller than the box into pieces that each fit, at word
 * boundaries; only a word that alone overfills the box is cut inside.
 */
export const splitLongText = (
  text: string,
  box: TextBox,
  fontSize: number
): string[] => {
  const fits = (candidate: string): boolean =>
    paragraphHeight(candidate, box.width, fontSize) <= box.height;
  if (fits(text)) {
    return [text];
  }
  const chunks: string[] = [];
  let current = "";
  for (const word of toWords(text)) {
    const candidate = current ? `${current} ${word}` : word;
    if (fits(candidate)) {
      current = candidate;
      continue;
    }
    if (current) {
      chunks.push(current);
    }
    let rest = word;
    while (!fits(rest)) {
      // Never zero, so the loop ends even for a box lower than one line.
      const length = takeFittingPrefix(rest, box, fontSize);
      if (length >= rest.length) {
        break;
      }
      chunks.push(rest.slice(0, length));
      rest = rest.slice(length);
    }
    current = rest;
  }
  if (current) {
    chunks.push(current);
  }
  return chunks;
};

const paginate = (
  items: string[],
  box: TextBox,
  fontSize: number
): string[][] => {
  const pages: string[][] = [];
  let page: string[] = [];
  let usedHeight = 0;
  for (const item of items.flatMap((entry) =>
    splitLongText(entry, box, fontSize)
  )) {
    const height = paragraphHeight(item, box.width, fontSize);
    if (page.length > 0 && usedHeight + height > box.height) {
      pages.push(page);
      page = [];
      usedHeight = 0;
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
  range: FontRange
): { fontSize: number; pages: string[][][] } => {
  const fittingSize = findFittingSize(columns, box, range);
  const fontSize = fittingSize ?? range.min;
  const paged = columns.map((items) =>
    fittingSize === null ? paginate(items, box, fontSize) : [items]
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
  range: FontRange
): FittedPages => {
  const { fontSize, pages } = fitColumns([items], box, range);
  return { fontSize, pages: pages.map(([page]) => page) };
};
