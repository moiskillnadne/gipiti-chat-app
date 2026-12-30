/**
 * Models often write a picture they have just drawn into the answer again, under
 * its card. The repeat is taken out of the text on screen only: the stored
 * message stays as it is. It is done on the text, without a markdown parser,
 * because the renderer is downloaded apart from the chat (`lazy-response.tsx`).
 */

import type { ChatMessage } from "@/lib/types";

/** A fence at a line start, a run of backticks, or the start of an image. */
const TOKEN =
  /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?(?<fence>`{3,}|~{3,})|(?<ticks>`+)|(?<image>\[\s*!\[|!\[|\[?!$)/gm;

const BLANK_LINE = /\n[ \t]*\n/g;

const ALT = String.raw`(?:\\.|\[[^\[\]\n]*\]|[^\[\]\\])*`;
const TITLE = String.raw`(?:\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\)))?\s*\)`;
const BARE_ADDRESS = String.raw`(?:\\.|\([^\s()]*\)|[^\s()\\])+`;

const IMAGE = String.raw`!\[${ALT}\]\(\s*(?:<(?<angled>[^<>\n]*)>|(?<bare>${BARE_ADDRESS}))${TITLE}`;
const PLAIN_IMAGE = new RegExp(IMAGE, "y");
const LINKED_IMAGE = new RegExp(
  String.raw`\[\s*${IMAGE}\s*\]\(\s*(?:<[^<>\n]*>|${BARE_ADDRESS})${TITLE}`,
  "y"
);

/** An image, linked or not, that the stream has not finished writing. */
const UNFINISHED_IMAGE =
  /^(?:\[\s*)?!\[(?:\\.|\[[^[\]\n]*\]|[^[\]\\\n])*(?:\](?:\((?:\s*<?(?<typed>[^\s<>()]*)(?<rest>[\s\S]*))?)?)?$/;

/** What may follow a whole address: `>`, a title, `)`, then the link's part. */
const UNFINISHED_REST =
  /^>?(?:\s+(?:"[^"\n]*"?|'[^'\n]*'?)?)?(?:\)\s*(?:\](?:\([^)\n]*)?)?)?$/;

/** Nothing but quote, list or heading markers before the image on its line. */
const EMPTY_LINE_START = /^[ \t>]*(?:(?:[-*+]|\d+[.)]|#{1,6})[ \t]*)?$/;

const LEADING_BLANK_LINES = /^(?:[ \t]*\n)+/;
const STARTS_WITH_BLANK_LINE = /^[ \t]*(?:\n|$)/;
const ENDS_WITH_BLANK_LINE = /\n[ \t]*\n$/;
const LEADING_SPACES = /^[ \t]+/;
const SPACE_AT_END = /[ \t]$/;

type TextRange = { start: number; end: number };

const findFrom = (
  pattern: RegExp,
  text: string,
  from: number
): RegExpExecArray | null => {
  pattern.lastIndex = from;
  return pattern.exec(text);
};

/** Where the fenced block ends; an open fence runs to the end. */
const skipFence = (text: string, from: number, fence: string): number => {
  const closing = new RegExp(`\\n[ \\t>]*${fence[0]}{${fence.length},}`, "g");
  const match = findFrom(closing, text, from);

  return match ? match.index + match[0].length : text.length;
};

/** Inline code ends at a run of the same length within the same paragraph. */
const skipInlineCode = (text: string, from: number, ticks: string): number => {
  const paragraphEnd = findFrom(BLANK_LINE, text, from)?.index ?? text.length;
  const closing = new RegExp(`(?<!\`)\`{${ticks.length}}(?!\`)`, "g");
  const match = findFrom(closing, text, from);

  return match && match.index < paragraphEnd
    ? match.index + ticks.length
    : from;
};

/** Whether the tail of the text may still turn into one of the pictures. */
const isUnfinishedRepeat = (
  text: string,
  start: number,
  imageUrls: readonly string[]
): boolean => {
  const tail = text.slice(start);

  // A lone `!` is punctuation unless it opens a line.
  if (tail === "!" || tail === "[!") {
    return EMPTY_LINE_START.test(
      text.slice(text.lastIndexOf("\n", start) + 1, start)
    );
  }

  const match = UNFINISHED_IMAGE.exec(tail);
  if (!match) {
    return false;
  }

  const { typed, rest } = match.groups ?? {};
  // No address yet: it is held back until it shows which picture it is.
  if (typed === undefined) {
    return true;
  }
  if (!rest) {
    return imageUrls.some((url) => url.startsWith(typed));
  }
  return imageUrls.includes(typed) && UNFINISHED_REST.test(rest);
};

const findRepeats = (
  text: string,
  imageUrls: readonly string[]
): TextRange[] => {
  const tokens = new RegExp(TOKEN);
  const repeats: TextRange[] = [];

  for (let match = tokens.exec(text); match; match = tokens.exec(text)) {
    const { fence, ticks, image } = match.groups ?? {};
    const start = match.index;

    if (fence) {
      tokens.lastIndex = skipFence(text, tokens.lastIndex, fence);
    } else if (ticks) {
      tokens.lastIndex = skipInlineCode(text, tokens.lastIndex, ticks);
    } else if (image && text[start - 1] !== "\\") {
      const pattern = image.startsWith("!") ? PLAIN_IMAGE : LINKED_IMAGE;
      const whole = findFrom(pattern, text, start);
      const address = whole?.groups?.angled ?? whole?.groups?.bare;

      if (whole && address && imageUrls.includes(address)) {
        repeats.push({ start, end: start + whole[0].length });
        tokens.lastIndex = start + whole[0].length;
      } else if (!whole && isUnfinishedRepeat(text, start, imageUrls)) {
        repeats.push({ start, end: text.length });
        break;
      }
    }
  }

  return repeats;
};

/** Join the text around a removed image, leaving no empty line behind. */
const joinAround = (head: string, tail: string): string => {
  const lineStart = head.lastIndexOf("\n") + 1;
  const lineEnd = tail.indexOf("\n");
  const restOfLine = lineEnd < 0 ? tail : tail.slice(0, lineEnd);

  if (
    !(EMPTY_LINE_START.test(head.slice(lineStart)) && restOfLine.trim() === "")
  ) {
    if (restOfLine.trim() === "") {
      return `${head.trimEnd()}${tail.slice(restOfLine.length)}`;
    }
    return SPACE_AT_END.test(head)
      ? `${head}${tail.replace(LEADING_SPACES, "")}`
      : `${head}${tail}`;
  }

  const before = head.slice(0, lineStart);
  const after = lineEnd < 0 ? "" : tail.slice(lineEnd + 1);
  const hasGap =
    ENDS_WITH_BLANK_LINE.test(before) || STARTS_WITH_BLANK_LINE.test(after);
  const keptBefore = before.trimEnd();
  const keptAfter = after.replace(LEADING_BLANK_LINES, "");

  if (!keptBefore) {
    return keptAfter;
  }
  if (!keptAfter.trim()) {
    return keptBefore;
  }
  return `${keptBefore}${hasGap ? "\n\n" : "\n"}${keptAfter}`;
};

/** The addresses of the pictures `generateImage` drew in this message. */
export const getGeneratedImageUrls = (parts: ChatMessage["parts"]): string[] =>
  parts.flatMap((part) =>
    part.type === "tool-generateImage" &&
    part.state === "output-available" &&
    part.output?.imageUrl
      ? [part.output.imageUrl]
      : []
  );

/**
 * The text without markdown images of the given addresses, and without an
 * unfinished one at its end. The same string comes back when there is none.
 */
export const hideRepeatedImages = (
  text: string,
  imageUrls: readonly string[]
): string => {
  if (imageUrls.length === 0 || !text.includes("!")) {
    return text;
  }

  return findRepeats(text, imageUrls).reduceRight(
    (visible, { start, end }) =>
      joinAround(visible.slice(0, start), visible.slice(end)),
    text
  );
};
