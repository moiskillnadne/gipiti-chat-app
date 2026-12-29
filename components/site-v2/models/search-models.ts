const WHITESPACE = /\s+/;

const normalize = (value: string): string =>
  value.toLowerCase().replaceAll("ё", "е").trim();

/** Every word of the query has to occur in the model's name or vendor. */
export const isModelMatch = (haystack: string, query: string): boolean => {
  const text = normalize(haystack);

  return normalize(query)
    .split(WHITESPACE)
    .every((word) => text.includes(word));
};
