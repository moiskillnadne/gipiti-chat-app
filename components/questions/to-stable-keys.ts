/** React keys for texts of a model, which may repeat: the text and its turn. */
export const toStableKeys = (texts: readonly string[]): string[] => {
  const seen = new Map<string, number>();

  return texts.map((text) => {
    const turn = (seen.get(text) ?? 0) + 1;
    seen.set(text, turn);
    return `${turn}:${text}`;
  });
};
