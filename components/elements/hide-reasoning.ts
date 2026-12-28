/**
 * Takes the reasoning a model wrote as `<think>…</think>` out of a message.
 * It is done on the text: Streamdown splits a message into blocks before any
 * plugin runs, so a tag with a blank line inside is never seen as one element.
 */

const HAS_REASONING = /<think/i;

/** A fence at a line start, a run of backticks, or an opening tag. */
const TOKEN =
  /^ {0,3}(?<fence>`{3,}|~{3,})|(?<ticks>`+)|(?<tag><think(?:\s[^<>]*)?>)/gim;

const CLOSING_TAG = /<\/think\s*>/gi;

const BLANK_LINE = /\n[ \t]*\n/g;

/** Only spaces from the line start: an indent of four is a code block. */
const LINE_INDENT = /(?:^|\n) {0,3}$/;

const INDENTED_CODE_LINE = /(?:^|\n)(?: {4}|\t)[ \t]*$/;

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
  const closing = new RegExp(`\\n {0,3}${fence[0]}{${fence.length},}`, "g");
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

export const hideReasoning = (text: string): string => {
  if (!HAS_REASONING.test(text)) {
    return text;
  }

  const tokens = new RegExp(TOKEN);
  let visible = "";
  let keptFrom = 0;

  for (let match = tokens.exec(text); match; match = tokens.exec(text)) {
    const { fence, ticks, tag } = match.groups ?? {};

    if (fence) {
      tokens.lastIndex = skipFence(text, tokens.lastIndex, fence);
    }

    if (ticks) {
      tokens.lastIndex = skipInlineCode(text, tokens.lastIndex, ticks);
    }

    const before = tag ? text.slice(0, match.index) : "";

    if (!tag || before.endsWith("\\") || INDENTED_CODE_LINE.test(before)) {
      continue;
    }

    const closing = findFrom(CLOSING_TAG, text, tokens.lastIndex);
    // A tag named in the middle of a sentence opens nothing.
    if (!(closing || LINE_INDENT.test(before))) {
      continue;
    }

    const end = closing ? closing.index + closing[0].length : text.length;
    visible += text.slice(keptFrom, match.index);
    keptFrom = end;
    tokens.lastIndex = end;
  }

  return visible + text.slice(keptFrom);
};
