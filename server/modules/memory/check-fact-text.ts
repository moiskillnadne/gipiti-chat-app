import { MAX_FACT_LENGTH } from "@/server/modules/memory/memory-config";
import {
  countFactCharacters,
  toStoredFactText,
} from "@/server/modules/memory/to-stored-fact-text";

/** The text to store, or null when nothing or too much is left of it. */
export const checkFactText = (input: string): string | null => {
  const text = toStoredFactText(input);
  const length = countFactCharacters(text);

  return length > 0 && length <= MAX_FACT_LENGTH ? text : null;
};
