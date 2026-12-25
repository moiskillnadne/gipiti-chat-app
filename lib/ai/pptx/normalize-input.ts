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
  chartSeries: (value) =>
    mapArray(value, (items) =>
      dropNulls(items)
        .map(normalizeSeries)
        .filter((series) => !isEmptySeries(series))
    ),
};

const isBlankList = (value: unknown): boolean =>
  Array.isArray(value) && value.every(isBlank);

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
  if (!isObject(parsed)) {
    return parsed;
  }
  return omitPlaceholders(
    Object.fromEntries(
      Object.entries(omitNullKeys(parsed)).map(([key, value]) => [
        key,
        FIELD_NORMALIZERS[key]?.(value) ?? value,
      ])
    )
  );
};

export const normalizeDeckInput = (input: unknown): unknown => {
  if (!isObject(input)) {
    return input;
  }
  const clean = omitNullKeys(input);
  return {
    ...clean,
    slides: mapArray(clean.slides, (slides) =>
      dropNulls(slides).map(normalizeSlide)
    ),
  };
};
