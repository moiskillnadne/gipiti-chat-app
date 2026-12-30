const FIRST_LETTER = /\p{L}/u;
const CYRILLIC = /\p{Script=Cyrillic}/u;
const CYRILLIC_ALL = /\p{Script=Cyrillic}/gu;
const LATIN_ALL = /\p{Script=Latin}/gu;

/**
 * Whether a thought title is written in Russian. A Russian title starts with a
 * Russian word ("Проверяю React Server Components"); one that starts with a
 * product name needs at least as many Cyrillic letters as Latin ones.
 */
export const isRussianTitle = (title: string): boolean => {
  const firstLetter = title.match(FIRST_LETTER)?.[0];
  if (!firstLetter) {
    return false;
  }
  if (CYRILLIC.test(firstLetter)) {
    return true;
  }
  const cyrillicCount = title.match(CYRILLIC_ALL)?.length ?? 0;
  const latinCount = title.match(LATIN_ALL)?.length ?? 0;
  return cyrillicCount >= latinCount;
};
