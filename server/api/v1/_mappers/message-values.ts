/** Readers for stored parts: nothing in a stored message is type-checked. */
import { readText } from "@/lib/messages/answer-steps/read-value";

/** A string as stored, without trimming: prose keeps its spaces. */
export const readString = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

export const readName = (value: unknown): string | undefined =>
  readText(value) ?? undefined;

export const readBoolean = (value: unknown): boolean | undefined =>
  typeof value === "boolean" ? value : undefined;

export const readCount = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : undefined;

/** Only an http(s) address is handed to the app. */
export const readWebAddress = (value: unknown): string | undefined => {
  const address = readName(value);
  if (!address) {
    return;
  }
  try {
    const { protocol } = new URL(address);
    return protocol === "http:" || protocol === "https:" ? address : undefined;
  } catch {
    return;
  }
};

/** The object without its `undefined` fields. */
export const compact = <T extends Record<string, unknown>>(record: T): T =>
  Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined)
  ) as T;
