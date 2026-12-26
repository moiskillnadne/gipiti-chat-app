export type RenderedFacts = {
  /** One JSON record per line; empty when there are no facts. */
  records: string;
  count: number;
};

/** `<` is escaped, so no fact can close the section it sits in. */
export const renderFacts = (
  facts: readonly { kind: string; text: string }[]
): RenderedFacts => ({
  records: facts
    .map(({ kind, text }) =>
      JSON.stringify({ kind, text }).replaceAll("<", "\\u003c")
    )
    .join("\n"),
  count: facts.length,
});
