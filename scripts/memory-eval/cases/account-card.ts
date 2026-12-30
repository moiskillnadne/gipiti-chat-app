/** The user message that answers a question card, as `buildAnswersText` writes it. */
export const card = (
  ...answers: readonly [question: string, answer: string][]
): string =>
  answers
    .map(([question, answer]) => `**${question}**  \n${answer}`)
    .join("\n\n");
