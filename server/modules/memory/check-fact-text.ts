import { MAX_FACT_LENGTH } from "@/server/modules/memory/memory-config";
import {
  countFactCharacters,
  toStoredFactText,
} from "@/server/modules/memory/to-stored-fact-text";
import { toComparableFact } from "@/server/modules/memory/validate-operations";

/** A longer input is refused before any work on it. */
const MAX_RAW_LENGTH = 2000;

/**
 * The text to store, or null when too much is left of it or nothing that says
 * anything (spaces, invisible characters, a full stop).
 */
export const checkFactText = (input: string): string | null => {
  if (input.length > MAX_RAW_LENGTH) {
    return null;
  }
  const text = toStoredFactText(input);
  const isEmpty = toComparableFact(text) === "";

  return isEmpty || countFactCharacters(text) > MAX_FACT_LENGTH ? null : text;
};
