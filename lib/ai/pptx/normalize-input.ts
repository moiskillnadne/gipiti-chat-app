/**
 * Repairs what models commonly get wrong in the tool input before the schema
 * sees it: nulls and blank placeholders instead of absent fields, numbers as
 * text and text as numbers, arrays as JSON strings, a lone string instead of a
 * list. Anything else is left for the schema to refuse.
 */

type JsonObject = Record<string, unknown>;

/** A comma with other than three digits after it cannot separate thousands. */
const DECIMAL_COMMA = /^-?(?:0,\d+|\d+,(?:\d{1,2}|\d{4,}))$/;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isPresent = (value: unknown): boolean =>
  value !== null && value !== undefined;

const isBlank = (value: unknown): boolean =>
  typeof value === "string" && value.trim() === "";

/** The array or object a string holds as JSON, else the value itself. */
const parseJson = (value: unknown): unknown => {
  if (typeof value !== "string") {
    return value;
  }
  const text = value.trim();
  if (!(text.startsWith("[") || text.startsWith("{"))) {
    return value;
  }
  try {
    return JSON.parse(text);
  } catch {
    // Not JSON after all: it is ordinary text, for the caller to judge.
    return value;
  }
};

const mapArray = (
  value: unknown,
  normalize: (items: unknown[]) => unknown[]
): unknown => {
  const parsed = parseJson(value);
  return Array.isArray(parsed) ? normalize(parsed) : parsed;
};

const toCellText = (value: unknown): unknown => {
  if (!isPresent(value)) {
    return "";
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  // A cell written as an object, such as {"text": "a"}: keep what it says.
  if (typeof value === "object") {
    return Object.values(value as JsonObject)
      .map(toCellText)
      .join(" ");
  }
  return value;
};

/** A list of strings; a lone string is a list of one. */
const toTextList = (value: unknown): unknown => {
  const parsed = parseJson(value);
  if (typeof parsed === "string") {
    return [parsed];
  }
  return Array.isArray(parsed) ? parsed.map(toCellText) : parsed;
};

const toBullets = (value: unknown): unknown => {
  const list = toTextList(value);
  return Array.isArray(list) ? list.filter((item) => !isBlank(item)) : list;
};

const toNumber = (value: unknown): unknown => {
  if (typeof value !== "string" || value.trim() === "") {
    return value;
  }
  const text = value.trim();
  const parsed = Number(
    DECIMAL_COMMA.test(text) ? text.replace(",", ".") : text
  );
  return Number.isFinite(parsed) ? parsed : value;
};

/** "28", "28pt", "28,5 px" or "28 points". */
const SIZE_TEXT =
  /^(\d+(?:[.,]\d+)?)\s*(?:(?:pt|px|points?|пт|пунктов|пункта|пункт)\.?)?$/i;
/** Words that ask for nothing but the usual look. */
const NO_CHOICE = new Set(["", "default", "auto", "none", "inherit"]);
const CHOICE_SYNONYMS: Record<string, string> = {
  centre: "center",
  centered: "center",
  centred: "center",
  middle: "center",
  fullscreen: "full",
  full_width: "full",
  even: "equal",
  left_wide: "wide_left",
  wider_left: "wide_left",
  wideleft: "wide_left",
  right_wide: "wide_right",
  wider_right: "wide_right",
  wideright: "wide_right",
};
const WORD_BREAKS = /[\s-]+/g;

/** A size that cannot be read becomes 0, which is reported as ignored. */
const toSize = (value: unknown): unknown => {
  if (typeof value === "number") {
    return value;
  }
  const text = typeof value === "string" ? value.trim().toLowerCase() : null;
  if (text !== null && NO_CHOICE.has(text)) {
    return;
  }
  const digits = text?.match(SIZE_TEXT)?.[1];
  return digits ? Number(digits.replace(",", ".")) : 0;
};

const toStyleText = (value: unknown): unknown => {
  const text = typeof value === "number" ? String(value) : value;
  return typeof text === "string" && NO_CHOICE.has(text.trim().toLowerCase())
    ? undefined
    : text;
};

const HEX_TEXT = /^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/**
 * A colour sent as an object or a list: the hex inside it, else its JSON, which
 * is reported as unreadable rather than refusing the deck.
 */
const toColorText = (value: unknown): unknown => {
  const parsed = parseJson(value);
  if (typeof parsed !== "object" || parsed === null) {
    return toStyleText(value);
  }
  const hex = Object.values(parsed).find(
    (entry) => typeof entry === "string" && HEX_TEXT.test(entry.trim())
  );
  return hex ?? JSON.stringify(parsed);
};

const toChoice = (value: unknown): unknown => {
  const text = toStyleText(value);
  if (typeof text !== "string") {
    return text;
  }
  const key = text.trim().toLowerCase().replace(WORD_BREAKS, "_");
  return CHOICE_SYNONYMS[key] ?? key;
};

const toFlag = (value: unknown): unknown => {
  const text = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (text === "true" || text === "false") {
    return text === "true";
  }
  return value;
};

const dropNulls = (items: unknown[]): unknown[] => items.filter(isPresent);

const omitNullKeys = (value: JsonObject): JsonObject =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => isPresent(entry))
  );

const normalizeSeries = (series: unknown): unknown => {
  if (!isObject(series)) {
    return series;
  }
  const clean = omitNullKeys(series);
  return {
    ...clean,
    name: clean.name ?? "",
    // A dropped null shows up as a value count that differs from the labels.
    values: mapArray(clean.values, (values) =>
      dropNulls(values)
        .filter((value) => !isBlank(value))
        .map(toNumber)
    ),
  };
};

const isEmptySeries = (series: unknown): boolean =>
  isObject(series) &&
  isBlank(series.name) &&
  Array.isArray(series.values) &&
  series.values.length === 0;

const FIELD_NORMALIZERS: Record<string, (value: unknown) => unknown> = {
  bullets: toBullets,
  leftBullets: toBullets,
  rightBullets: toBullets,
  tableHeader: toTextList,
  tableRows: (value) => {
    const rows = typeof value === "string" ? parseJson(value) : value;
    const list = typeof rows === "string" ? [rows] : rows;
    return mapArray(list, (items) => dropNulls(items).map(toTextList));
  },
  chartLabels: toTextList,
  titleSize: toSize,
  textSize: toSize,
  align: toChoice,
  imagePosition: toChoice,
  columns: toChoice,
  backgroundColor: toColorText,
  titleColor: toColorText,
  textColor: toColorText,
  chartSeries: (value) =>
    mapArray(value, (items) =>
      dropNulls(items)
        .map(normalizeSeries)
        .filter((series) => !isEmptySeries(series))
    ),
};

const isBlankList = (value: unknown): boolean =>
  Array.isArray(value) && value.every(isBlank);

const DECK_STYLE_NORMALIZERS: Record<string, (value: unknown) => unknown> = {
  accentColor: toColorText,
  backgroundColor: toColorText,
  textColor: toColorText,
  font: toStyleText,
  useTemplate: toFlag,
};

/** `value` with the fields that have a normalizer rewritten by it. */
const normalizeFields = (value: JsonObject): JsonObject =>
  Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      FIELD_NORMALIZERS[key] ? FIELD_NORMALIZERS[key](entry) : entry,
    ])
  );

/** Fields a model filled only with placeholders count as absent. */
const omitPlaceholders = (slide: JsonObject): JsonObject => {
  const clean = { ...slide };
  const { tableRows, tableHeader, chartLabels, chartSeries } = clean;
  if (Array.isArray(tableRows) && tableRows.every(isBlankList)) {
    clean.tableRows = undefined;
    if (isBlankList(tableHeader)) {
      clean.tableHeader = undefined;
    }
  }
  if (isBlankList(chartLabels)) {
    clean.chartLabels = undefined;
  }
  if (Array.isArray(chartSeries) && chartSeries.length === 0) {
    clean.chartSeries = undefined;
  }
  return clean;
};

const normalizeSlide = (slide: unknown): unknown => {
  const parsed = parseJson(slide);
  return isObject(parsed)
    ? omitPlaceholders(normalizeFields(omitNullKeys(parsed)))
    : parsed;
};

export const normalizeDeckInput = (input: unknown): unknown => {
  if (!isObject(input)) {
    return input;
  }
  const clean = omitNullKeys(input);
  for (const [field, normalize] of Object.entries(DECK_STYLE_NORMALIZERS)) {
    if (field in clean) {
      clean[field] = normalize(clean[field]);
    }
  }
  return {
    ...clean,
    slides: mapArray(clean.slides, (slides) =>
      dropNulls(slides).map(normalizeSlide)
    ),
  };
};
