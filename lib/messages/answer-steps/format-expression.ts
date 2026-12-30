const THOUSANDS_SPACE = "\u00a0";
const THOUSANDS = /\B(?=(\d{3})+$)/g;
/** Russian typography: four digits are written together, so a year is too. */
const MIN_GROUPED_DIGITS = 5;
const LINE_BREAK = /[\r\n\u2028\u2029]/;
/** After these a sign may belong to the next number or not. */
const WORD_OPERATORS: ReadonlySet<string> = new Set([
  "mod",
  "to",
  "in",
  "and",
  "or",
  "not",
  "xor",
]);
const PLAIN_NUMBER = /^(-?)(\d+)(?:\.(\d+))?$/;
/** A number, a name, an operator or bracket, or a run of spaces. */
const TOKEN = /(\d+(?:\.\d+)?)|([A-Za-z_]\w*)|([+\-*/^%()])|(\s+)/y;
const OPERATOR_SIGNS: Readonly<Record<string, string>> = {
  "+": "+",
  "-": "−",
  "*": "×",
  "/": "÷",
};

type Token = {
  type: "number" | "name" | "symbol" | "space";
  value: string;
};

/** `-19500.5` → `−19 500,5`. Any other text, `1e+21` too, stays as it is. */
export const formatNumber = (text: string): string => {
  const match = text.match(PLAIN_NUMBER);
  if (!match) {
    return text;
  }
  const [, minus, integer, fraction] = match;
  const grouped =
    integer.length < MIN_GROUPED_DIGITS
      ? integer
      : integer.replace(THOUSANDS, THOUSANDS_SPACE);
  return `${minus ? "−" : ""}${grouped}${fraction ? `,${fraction}` : ""}`;
};

/** Null when the expression holds anything that cannot be rewritten safely. */
const tokenize = (expression: string): Token[] | null => {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < expression.length) {
    const match = TOKEN.exec(expression);
    if (!match) {
      return null;
    }
    const [value, number, name, symbol] = match;
    const previous = tokens.at(-1);
    // `1e5`, `0xFF`, `2pi`: a letter stuck to a number changes its meaning.
    if (name && previous?.type === "number") {
      return null;
    }
    // `**` is not an operator this function knows.
    if (symbol === "*" && previous?.value === "*") {
      return null;
    }
    if (number) {
      tokens.push({ type: "number", value });
    } else if (name) {
      tokens.push({ type: "name", value });
    } else {
      tokens.push({ type: symbol ? "symbol" : "space", value });
    }
  }
  return tokens;
};

/** A sign after nothing, an operator or an opening bracket belongs to a number. */
const isUnaryAfter = (previous: Token | undefined): boolean =>
  !previous || (previous.type === "symbol" && previous.value !== ")");

/**
 * An expression as a person writes it: `150000 * 0.13` → `150 000 × 0,13`.
 * Returned unchanged when unsure: a comma between function arguments would
 * read as a decimal comma, and `1e5` is not `1 e 5`.
 */
export const formatExpression = (expression: string): string => {
  const trimmed = expression.trim();
  // A line break separates two expressions; on one line they would merge.
  const tokens = LINE_BREAK.test(trimmed) ? null : tokenize(trimmed);
  if (!tokens) {
    return expression;
  }

  const parts: string[] = [];
  let previous: Token | undefined;
  let hasSpaceBefore = false;
  for (const token of tokens) {
    if (token.type === "space") {
      hasSpaceBefore = true;
      continue;
    }
    const sign = OPERATOR_SIGNS[token.value];
    const isUnary = isUnaryAfter(previous);
    // After `%` or a word operator the sign can be either: left as typed.
    if (
      sign &&
      (previous?.value === "%" || WORD_OPERATORS.has(previous?.value ?? ""))
    ) {
      return expression;
    }
    if (sign && !isUnary) {
      parts.push(` ${sign} `);
    } else {
      // No space after an operator: it has its own, and a sign takes none.
      const isAfterOperator =
        OPERATOR_SIGNS[previous?.value ?? ""] !== undefined;
      if (hasSpaceBefore && previous && !isAfterOperator) {
        parts.push(" ");
      }
      parts.push(
        sign ??
          (token.type === "number" ? formatNumber(token.value) : token.value)
      );
    }
    hasSpaceBefore = false;
    previous = token;
  }
  return parts.join("");
};
