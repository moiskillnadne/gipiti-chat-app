export type MatchParts = {
  before: string;
  match: string;
  after: string;
};

/** "2,4" under 3 s (one decimal, comma), whole seconds from 3 s. */
export function formatAnswerSeconds(seconds: number): string {
  if (seconds < 3) {
    return seconds.toFixed(1).replace(".", ",");
  }
  return String(Math.round(seconds));
}

/** Splits a name around the first case-insensitive match of the query; null when none. */
export function splitMatch(name: string, query: string): MatchParts | null {
  const normalizedQuery = query.trim().toLowerCase();
  if (normalizedQuery === "") {
    return null;
  }
  const index = name.toLowerCase().indexOf(normalizedQuery);
  if (index < 0) {
    return null;
  }
  const end = index + normalizedQuery.length;
  return {
    before: name.slice(0, index),
    match: name.slice(index, end),
    after: name.slice(end),
  };
}

export function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}
