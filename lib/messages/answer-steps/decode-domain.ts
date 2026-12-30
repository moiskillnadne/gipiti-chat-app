/**
 * Punycode decoding (RFC 3492) of host names, for display only. Written here
 * because browsers have no function for it and Node's `punycode` is deprecated.
 */

const BASE = 36;
const T_MIN = 1;
const T_MAX = 26;
const SKEW = 38;
const DAMP = 700;
const INITIAL_BIAS = 72;
const INITIAL_CODE = 128;
const MAX_CODE_POINT = 0x10_ff_ff;

const PREFIX = "xn--";
/** A decoded label of another alphabet stays encoded: it may imitate Latin. */
const CYRILLIC_LABEL = /^[\p{Script=Cyrillic}\d-]+$/u;
/** Nothing but letters that look like Latin ones, so it reads as Latin. */
const LATIN_TWINS_LABEL = /^[асԁеһіјӏорԛѕԝху\d-]+$/u;

const toDigit = (character: string): number => {
  const code = character.toLowerCase().charCodeAt(0);
  if (code >= 48 && code <= 57) {
    return code - 22;
  }
  return code >= 97 && code <= 122 ? code - 97 : BASE;
};

const adaptBias = (delta: number, length: number, isFirst: boolean): number => {
  let rest = Math.floor(delta / (isFirst ? DAMP : 2));
  rest += Math.floor(rest / length);
  let k = 0;
  while (rest > ((BASE - T_MIN) * T_MAX) / 2) {
    rest = Math.floor(rest / (BASE - T_MIN));
    k += BASE;
  }
  return k + Math.floor(((BASE - T_MIN + 1) * rest) / (rest + SKEW));
};

/** Null when the text is not valid Punycode. */
const decodePunycode = (encoded: string): string | null => {
  const delimiter = encoded.lastIndexOf("-");
  const output = [...encoded.slice(0, Math.max(delimiter, 0))];
  let position = delimiter > 0 ? delimiter + 1 : 0;
  let code = INITIAL_CODE;
  let index = 0;
  let bias = INITIAL_BIAS;

  while (position < encoded.length) {
    const previousIndex = index;
    let weight = 1;
    for (let k = BASE; ; k += BASE) {
      const digit = toDigit(encoded.charAt(position));
      position += 1;
      if (digit >= BASE) {
        return null;
      }
      index += digit * weight;
      const threshold = Math.min(Math.max(k - bias, T_MIN), T_MAX);
      if (digit < threshold) {
        break;
      }
      weight *= BASE - threshold;
    }
    const length = output.length + 1;
    bias = adaptBias(index - previousIndex, length, previousIndex === 0);
    code += Math.floor(index / length);
    index %= length;
    if (code > MAX_CODE_POINT) {
      return null;
    }
    output.splice(index, 0, String.fromCodePoint(code));
    index += 1;
  }

  return output.join("");
};

const decodeLabel = (label: string): string => {
  if (!label.startsWith(PREFIX)) {
    return label;
  }
  const decoded = decodePunycode(label.slice(PREFIX.length));
  return decoded && CYRILLIC_LABEL.test(decoded) ? decoded : label;
};

/**
 * `xn--80aswg.xn--p1ai` → `сайт.рф`. Under a top-level domain that is not
 * Cyrillic, a label that could pass for a Latin word stays encoded.
 */
export const decodeDomain = (domain: string): string => {
  const labels = domain.split(".");
  const decoded = labels.map(decodeLabel);
  const hasCyrillicTop = CYRILLIC_LABEL.test(decoded.at(-1) ?? "");

  return decoded
    .map((text, index) =>
      !hasCyrillicTop && text !== labels[index] && LATIN_TWINS_LABEL.test(text)
        ? labels[index]
        : text
    )
    .join(".");
};
