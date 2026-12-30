/** Guards for tool inputs and outputs: a stored message is not type-checked. */

export const toRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};

/** A trimmed, non-empty string, or null. */
export const readText = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

export const readList = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];
