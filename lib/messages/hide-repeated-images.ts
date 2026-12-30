/**
 * Models often write a picture they have just drawn into the answer again, under
 * its card. The repeat is hidden on screen only, and only in the two shapes they
 * write: `![alt](address)` alone on its line or inside a line of ordinary text.
 * Anything else stays: a repeat on screen is harmless, a damaged answer is not.
 */

import type { ChatMessage } from "@/lib/types";

/** An image, or the start of one that is still being written. */
const IMAGE = /^!\[[^[\]]*(?:\](?:\(([^()\s<>]*)(\))?)?)?/;
const FENCE = /^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)?(`{3,}|~{3,})(.*)$/;
/** Indented, a list item, a quote, a heading, a table row or HTML. */
const NOT_ORDINARY = /^(?:[ \t]|[-*+][ \t]|\d+[.)][ \t]|>|#)|\||<[a-z/]/i;
/** Emphasis or a link around the image, or an escaped `!`. */
const OPENS_AROUND = /[*_~[\\]$/;
const CLOSES_AROUND = /^[*_~\]]/;
const ENDS_IN_A_MARK = /(?:^| )!$/;
const INDENTED = /^[ \t]+\S/;

/** The length of the backtick run that is still open after `text`. */
const openTicksAfter = (open: number, text: string): number =>
  (text.match(/`+/g) ?? []).reduce((current, { length }) => {
    if (current === 0) {
      return length;
    }
    return current === length ? 0 : current;
  }, open);

/** The line without its repeat; the line itself when there is nothing to hide. */
const hideInLine = (
  line: string,
  imageUrls: readonly string[],
  {
    openTicks,
    isTail,
    isWriting,
  }: { openTicks: number; isTail: boolean; isWriting: boolean }
): string => {
  const isLoneMark = isTail && isWriting && ENDS_IN_A_MARK.test(line);
  const start = isLoneMark ? line.length - 1 : line.indexOf("![");
  // More than one image on a line is not a shape we hide.
  if (start < 0 || (!isLoneMark && start !== line.lastIndexOf("!["))) {
    return line;
  }

  const rest = line.slice(start);
  const [written = "!", address, closing] = IMAGE.exec(rest) ?? [];
  // Without an address yet, it may still turn out to be any picture.
  const isUnfinishedOurs =
    isTail &&
    written === rest &&
    (address ? imageUrls.some((url) => url.startsWith(address)) : isWriting);
  if (!(closing ? imageUrls.includes(address) : isUnfinishedOurs)) {
    return line;
  }

  const head = line.slice(0, start);
  let tail = line.slice(start + written.length);
  // Inline code, or something around the image: leave it as written.
  if (
    openTicksAfter(openTicks, head) ||
    OPENS_AROUND.test(head) ||
    CLOSES_AROUND.test(tail)
  ) {
    return line;
  }
  if (!head || head.endsWith(" ")) {
    tail = tail.trimStart();
  }
  const shown = tail.trim() ? `${head}${tail}` : head.trimEnd();
  // What is left must not turn into a list, a heading or a code block.
  return NOT_ORDINARY.test(line) || NOT_ORDINARY.test(shown) ? line : shown;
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
 * The text without the repeats of the given pictures. `isWriting` also holds
 * back an image at the end that has no address yet. The same string comes back
 * when nothing is hidden.
 */
export const hideRepeatedImages = (
  text: string,
  imageUrls: readonly string[],
  { isWriting }: { isWriting: boolean }
): string => {
  const mayHide =
    isWriting ||
    text.slice(text.lastIndexOf("\n") + 1).includes("![") ||
    imageUrls.some((url) => text.includes(url));
  if (imageUrls.length === 0 || !text.includes("!") || !mayHide) {
    return text;
  }

  const lines = text.split("\n");
  const kept: string[] = [];
  let fence = "";
  let openTicks = 0;
  let isAfterRemoved = false;

  for (const [index, line] of lines.entries()) {
    const [, marks = "", info = ""] = FENCE.exec(line) ?? [];
    const isCode = Boolean(fence || marks);
    if (!fence) {
      fence = marks;
    } else if (marks.startsWith(fence) && !info.trim()) {
      fence = "";
    }

    const isTail = index === lines.length - 1;
    let shown = isCode
      ? line
      : hideInLine(line, imageUrls, { openTicks, isTail, isWriting });
    // An indented line under a removed one would change its meaning.
    if (!shown && INDENTED.test(lines[index + 1] ?? "")) {
      shown = line;
    }
    const isBlank = !line.trim();
    openTicks = isCode || isBlank ? 0 : openTicksAfter(openTicks, line);

    const isRemoved = shown !== line && !shown;
    // At most one blank line stays where a line was removed.
    const isSpare = isAfterRemoved && isBlank && !kept.at(-1)?.trim();
    if (!(isRemoved || isSpare)) {
      kept.push(shown);
    }
    isAfterRemoved = isRemoved || (isAfterRemoved && isBlank);
  }

  const joined = kept.join("\n");
  return isAfterRemoved ? joined.trimEnd() : joined;
};
