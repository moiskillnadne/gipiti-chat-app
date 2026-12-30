type ToolPartResult = {
  state?: string;
  output?: unknown;
};

/**
 * A document or image call the tool sent back to the model to fix (`needsFix`)
 * gets no card: it is not a failure the user should see, and a retry follows.
 */
export const isHiddenDocumentResult = (part: object): boolean => {
  const { state, output } = part as ToolPartResult;
  return (
    state === "output-available" &&
    (output as { needsFix?: boolean } | undefined)?.needsFix === true
  );
};
