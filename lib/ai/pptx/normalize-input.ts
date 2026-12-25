/**
 * Repairs what models commonly get wrong in the tool input before the schema
 * sees it: null instead of an absent field, numbers as text and text as
 * numbers. Anything else is left for the schema to refuse.
 */

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isPresent = (value: unknown): boolean =>
  value !== null && value !== undefined;

const mapArray = (
  value: unknown,
  normalize: (items: unknown[]) => unknown[]
): unknown => (Array.isArray(value) ? normalize(value) : value);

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

const toCells = (value: unknown): unknown =>
  mapArray(value, (cells) => cells.map(toCellText));

const toNumber = (value: unknown): unknown => {
  if (typeof value !== "string" || value.trim() === "") {
    return value;
  }
  const parsed = Number(value);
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
    // A dropped null shows up as a value count that differs from the labels.
    values: mapArray(clean.values, (values) => dropNulls(values).map(toNumber)),
  };
};

const FIELD_NORMALIZERS: Record<string, (value: unknown) => unknown> = {
  bullets: (value) => mapArray(value, dropNulls),
  leftBullets: (value) => mapArray(value, dropNulls),
  rightBullets: (value) => mapArray(value, dropNulls),
  tableHeader: toCells,
  tableRows: (value) => mapArray(value, (rows) => dropNulls(rows).map(toCells)),
  chartLabels: toCells,
  chartSeries: (value) =>
    mapArray(value, (items) => dropNulls(items).map(normalizeSeries)),
};

const normalizeSlide = (slide: unknown): unknown => {
  if (!isObject(slide)) {
    return slide;
  }
  return Object.fromEntries(
    Object.entries(omitNullKeys(slide)).map(([key, value]) => [
      key,
      FIELD_NORMALIZERS[key]?.(value) ?? value,
    ])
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
