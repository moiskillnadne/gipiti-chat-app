/**
 * The simple Markdown of a service's question as plain text. Nothing of what it
 * says is lost: only the marks go, and the path of a link, whose host stays.
 * Whatever is not clearly a mark is left as it is.
 */

/** Stands for a piece that must not be touched; private use, never in text. */
const HOLE = "\uE000";
const HOLE_PATTERN = /\uE000(\d+)\uE000/g;
const CODE_PATTERN = /`([^`\n]+)`/g;
const LINK_PATTERN =
  /!?\[((?:[^[\]\n]|\[[^[\]\n]*\])*)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/g;
const BARE_URL_PATTERN = /https?:\/\/[^\s<>]*[^\s<>.,;:!?)*`'"\]]/g;
const HEADING_PATTERN = /^ {0,3}#{1,6} +/gm;
/** A pair of marks around words, not inside a word and not beside a space. */
const EMPHASIS_PATTERNS = [
  /(?<![\p{L}\p{N}*])\*\*(?=[^\s*])([^\n]*?[^\s*])\*\*(?![\p{L}\p{N}*])/gu,
  /(?<![\p{L}\p{N}_])__(?=[^\s_])([^\n]*?[^\s_])__(?![\p{L}\p{N}_])/gu,
  /(?<![\p{L}\p{N}*\\])\*(?=[^\s*])([^*\n]*?[^\s*\\])\*(?![\p{L}\p{N}*])/gu,
];

const hostOf = (address: string): string | null => {
  try {
    return new URL(address).host;
  } catch {
    return null;
  }
};

export const toPlainText = (markdown: string): string => {
  const kept: string[] = [];
  const keep = (piece: string): string =>
    `${HOLE}${kept.push(piece) - 1}${HOLE}`;

  let text = markdown
    .replaceAll(HOLE, "")
    .replace(CODE_PATTERN, (_match, code: string) => keep(code))
    .replace(LINK_PATTERN, (match, label: string, address: string) => {
      const host = hostOf(address);
      if (!host) {
        return keep(match);
      }

      return keep(label.trim() ? `${label} (${host})` : host);
    })
    .replace(BARE_URL_PATTERN, (address) => keep(address))
    .replace(HEADING_PATTERN, "");

  for (const pattern of EMPHASIS_PATTERNS) {
    text = text.replace(pattern, "$1");
  }

  // A kept piece may hold another one, as a link with code in its text does.
  const restore = (value: string): string =>
    value.replace(HOLE_PATTERN, (_match, index: string) =>
      restore(kept[Number(index)] ?? "")
    );

  return restore(text);
};
