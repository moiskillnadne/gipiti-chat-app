import type { ProjectDto } from "@/client/shared/api/types";

export type TextSegment = {
  /** Where the segment starts in the whole text: a stable React key. */
  start: number;
  text: string;
  isMatch: boolean;
};

const foldCharacter = (character: string): string => {
  const lower = character.toLowerCase();
  // A lower case of another length would shift every later match position.
  const folded = lower.length === character.length ? lower : character;

  return folded === "ё" ? "е" : folded;
};

/** Any letter case, "е" and "ё" as one; the length of the text is kept. */
export const foldForSearch = (text: string): string =>
  Array.from(text, foldCharacter).join("");

export const filterProjectsByName = (
  projects: readonly ProjectDto[],
  query: string
): ProjectDto[] => {
  const needle = foldForSearch(query.trim());

  return needle
    ? projects.filter((project) => foldForSearch(project.name).includes(needle))
    : [];
};

/** The text cut into the parts that match the query and the parts that do not. */
export const splitByMatch = (text: string, query: string): TextSegment[] => {
  const needle = foldForSearch(query.trim());
  if (!needle) {
    return [{ start: 0, text, isMatch: false }];
  }

  const haystack = foldForSearch(text);
  const segments: TextSegment[] = [];
  let position = 0;

  while (position < text.length) {
    const found = haystack.indexOf(needle, position);
    const plainEnd = found === -1 ? text.length : found;
    if (plainEnd > position) {
      segments.push({
        start: position,
        text: text.slice(position, plainEnd),
        isMatch: false,
      });
    }
    if (found === -1) {
      break;
    }
    position = found + needle.length;
    segments.push({
      start: found,
      text: text.slice(found, position),
      isMatch: true,
    });
  }

  return segments;
};
