/**
 * Finds what must never be written into memory automatically. It errs towards
 * silence on plain numbers: years, prices, dates and standard numbers (GOST)
 * are common in project facts.
 */
export type SensitiveKind =
  | "email"
  | "secret_key"
  | "password"
  | "card"
  | "snils"
  | "inn"
  | "passport"
  | "phone";

// "icon@2x.png" is a file name, not an address.
const EMAIL =
  /[\p{L}\d._%+-]+@(?!\d+(?:\.\d+)?x\.)[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.\p{L}{2,}/u;

const SECRET_PATTERNS: readonly RegExp[] = [
  // Credentials in a URL: scheme://user:password@host
  /[a-z][a-z0-9+.-]*:\/\/[^\s/:@]*:[^\s/@]+@[^\s/]+/i,
  // "токен abcd1234efgh5678": no colon, so only a solid run of both
  /(?:token|токен|api[-_ ]?key|secret|ключ)\s+(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{12,}(?![\w.-])/i,
  /(?<![A-Za-z])(?:sk|pk|rk)[-_][A-Za-z0-9_-]{16,}/,
  /(?<![A-Za-z])(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{20,}/,
  /AIza[A-Za-z0-9_-]{30,}/,
  /(?<![A-Z])AKIA[A-Z0-9]{16}/,
  /xox[abprs]-[A-Za-z0-9-]{10,}/,
  /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /Bearer\s+[A-Za-z0-9._-]{20,}/,
  /(?<!\d)\d{8,10}:[A-Za-z0-9_-]{35}/,
  /(?:api[-_ ]?key|secret|token|токен|ключ)\s*[:=]\s*(?=[\w.-]*\d)(?=[\w.-]*[a-z])[\w.-]{12,}/i,
];

const URL_PATTERN = /https?:\/\/\S+/g;
const LONG_WORD = /[A-Za-z0-9_]{32,}/g;
const LOWER_CASE = /[a-z]/;
const UPPER_CASE = /[A-Z]/;
const DIGIT = /\d/;
const NOT_DIGITS = /\D/g;
const DASHES = /[‐‑‒–—―−]/g;
const INVISIBLE = /[\u00ad\u200b-\u200d\u2060\ufeff]/g;
const SPACE_RUNS = /[^\S\n]+/g;
const SPACES_AT_LINE_ENDS = / ?\n ?/g;
const ALL_ZEROS = /^0+$/;
const TWELVE_DIGITS = /(?<!\d)\d{12}(?!\d)/g;
const LABELLED_INN = /(?:инн|inn)(?![\p{L}])[^\d\n]{0,20}(\d{10})(?!\d)/giu;

const PASSWORD_WORD =
  "(?<![\\p{L}])(?:парол(?:ь|я|ю|ем|е)|password|passwd|пин[- ]?код|pin)(?![\\p{L}])";

const PASSWORD_PATTERNS: readonly RegExp[] = [
  // "пароль: qwerty", "пароль от роутера = 12345"
  new RegExp(`${PASSWORD_WORD}[^:=\\n.]{0,30}[:=]\\s*[!-~]{3,}`, "iu"),
  // "пароль: котик": one word after the colon
  new RegExp(`${PASSWORD_WORD}\\s*[:=]\\s*[^\\s,.;]{3,}(?=[.;,]?$)`, "imu"),
  // "пароль зима2026", "пароль от wifi Qwerty123": the value right after the
  // word, so that "пароль хэшируем через bcrypt12" stays
  new RegExp(
    `${PASSWORD_WORD}(?: (?:от|на|для|к) \\S+)?(?: (?:у нас|такой|теперь|новый))? (?=\\S*\\d)(?=\\S*\\p{L})[\\p{L}\\d!@#$%^&*_+=?.-]{4,}`,
    "iu"
  ),
  /(?<![\p{L}])pass\s*[:=]\s*(?=\S*\d)\S{4,}/iu,
  // A labelled PIN or card code
  /(?<![\p{L}])(?:pin(?:[- ]?code)?|пин(?:[- ]?код)?|cvv2?|cvc2?)(?![\p{L}])[^\d\n.]{0,20}(?<!\d)\d{3,6}(?!\d)/iu,
];

const PHONE_PATTERNS: readonly RegExp[] = [
  // Russian numbers: +7 / 8 / 7 and ten digits
  /(?<![\d\p{L}])(?:\+7|8|7)[\s\-().]{0,3}[3489]\d{2}[\s\-().]{0,3}\d{3}[\s.-]?\d{2}[\s.-]?\d{2}(?!\d)/u,
  // Without the country code: (495) 123-45-67, 916 123-45-67
  /\(\d{3,5}\)\s?\d{2,3}[\s.-]\d{2}[\s.-]?\d{2}(?!\d)/,
  /(?<!\d)9\d{2}[\s.-]\d{3}[\s.-]\d{2}[\s.-]\d{2}(?!\d)/,
  // "тел 9161234567"
  /(?<![\p{L}])(?:тел(?:ефон\p{L}{0,3})?|моб(?:ильный)?|phone)(?![\p{L}])[^\d\n]{0,10}9\d{9}(?!\d)/iu,
  // International: a plus and at least ten digits
  /\+(?:[\s\-().]{0,2}\d){10,15}(?!\d)/,
];

// "№" is written "#" here: NFKC would turn it into the letters "No".
const PASSPORT_PATTERNS: readonly RegExp[] = [
  /паспорт[^\d\n]{0,30}\d{2}\s?\d{2}\s?(?:(?:#|номер)\s?)?\d{6}(?!\d)/i,
  /паспорт[^\d\n]{0,30}\d{2}\s?(?:#\s?)?\d{7}(?!\d)/i,
  /passport[^\d\n]{0,30}[A-Z]{0,2}\d{7,10}/i,
  /серия\s*\d{2}\s?\d{2}\s*,?\s*(?:номер|#)\s*\d{6}/i,
];

/** 13 to 19 digits, solid or grouped as cards are printed, or 8 and 8. */
const CARD_CANDIDATE =
  /(?<!\d)(?:\d{13,19}|\d{4}(?:[ .-]\d{4}){2}[ .-]\d{1,4}(?:[ .-]\d{3})?|\d{4}[ .-]\d{6}[ .-]\d{5}|\d{8}[ .-]\d{8})(?!\d)/g;
const CARD_PREFIX = /^[2-6]/;
const YEAR_GROUPS = /^(?:(?:19|20)\d{2}[ .-]?){4}$/;

const isLuhnValid = (digits: string): boolean => {
  const sum = [...digits].reverse().reduce((total, char, index) => {
    const doubled = Number(char) * (index % 2 === 0 ? 1 : 2);
    return total + (doubled > 9 ? doubled - 9 : doubled);
  }, 0);
  return sum % 10 === 0;
};

const hasCard = (text: string): boolean =>
  [...text.matchAll(CARD_CANDIDATE)].some(([candidate]) => {
    const digits = candidate.replace(NOT_DIGITS, "");
    return (
      CARD_PREFIX.test(digits) &&
      !YEAR_GROUPS.test(candidate) &&
      isLuhnValid(digits)
    );
  });

const weightedSum = (digits: string, weights: readonly number[]): number =>
  weights.reduce(
    (total, weight, index) => total + weight * Number(digits[index]),
    0
  );

const SNILS_CANDIDATE = /(?<!\d)\d{3}[- ]?\d{3}[- ]?\d{3}[- ]?\d{2}(?!\d)/g;

const isSnils = (digits: string): boolean => {
  if (ALL_ZEROS.test(digits)) {
    return false;
  }
  const sum = weightedSum(digits, [9, 8, 7, 6, 5, 4, 3, 2, 1]);
  const check = (sum % 101) % 100;
  return check === Number(digits.slice(9));
};

const hasSnils = (text: string): boolean =>
  [...text.matchAll(SNILS_CANDIDATE)].some(([candidate]) =>
    isSnils(candidate.replace(NOT_DIGITS, ""))
  );

const INN_10 = [2, 4, 10, 3, 5, 9, 4, 6, 8];
const INN_11 = [7, 2, 4, 10, 3, 5, 9, 4, 6, 8];
const INN_12 = [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8];

const checkDigit = (digits: string, weights: readonly number[]): number =>
  (weightedSum(digits, weights) % 11) % 10;

const isInn = (digits: string): boolean => {
  if (ALL_ZEROS.test(digits)) {
    return false;
  }
  return digits.length === 10
    ? checkDigit(digits, INN_10) === Number(digits[9])
    : checkDigit(digits, INN_11) === Number(digits[10]) &&
        checkDigit(digits, INN_12) === Number(digits[11]);
};

/**
 * A personal INN (12 digits, two check digits) is found anywhere. A 10-digit
 * one only next to the word: one plain number in ten passes its check.
 */
const hasInn = (text: string): boolean =>
  [...text.matchAll(TWELVE_DIGITS), ...text.matchAll(LABELLED_INN)].some(
    (match) => isInn(match[1] ?? match[0])
  );

const hasSecretKey = (text: string): boolean =>
  SECRET_PATTERNS.some((pattern) => pattern.test(text)) ||
  [...text.replace(URL_PATTERN, " ").matchAll(LONG_WORD)].some(
    ([word]) =>
      LOWER_CASE.test(word) && UPPER_CASE.test(word) && DIGIT.test(word)
  );

const matchesAny =
  (patterns: readonly RegExp[]) =>
  (text: string): boolean =>
    patterns.some((pattern) => pattern.test(text));

/** Checked in order: the more specific numbers before the phone patterns. */
const DETECTORS: readonly [SensitiveKind, (text: string) => boolean][] = [
  ["secret_key", hasSecretKey],
  ["email", (text) => EMAIL.test(text)],
  ["password", matchesAny(PASSWORD_PATTERNS)],
  ["card", hasCard],
  ["snils", hasSnils],
  ["inn", hasInn],
  ["passport", matchesAny(PASSPORT_PATTERNS)],
  ["phone", matchesAny(PHONE_PATTERNS)],
];

/** One spelling for invisible characters, spaces, dashes and "№". */
const toScannable = (text: string): string =>
  text
    .replaceAll("№", "#")
    .normalize("NFKC")
    .replace(INVISIBLE, "")
    .replace(DASHES, "-")
    .replace(SPACE_RUNS, " ")
    .replace(SPACES_AT_LINE_ENDS, "\n");

export const findSensitiveData = (text: string): SensitiveKind | null => {
  const scannable = toScannable(text);
  return DETECTORS.find(([, detect]) => detect(scannable))?.[0] ?? null;
};
