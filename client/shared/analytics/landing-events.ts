import { track } from "./analytics";

type SubmittedPrompt = {
  /** What the field holds. Only compared here, never sent. */
  text: string;
  /** The id of the task or example the field is on. */
  task: string;
  /** Every text the page puts into the field itself. */
  exampleTexts: readonly string[];
};

/**
 * The home page's field was submitted. Says which task it was on and whether
 * the visitor wrote their own text; the text itself never leaves the page.
 */
export const reportPromptSubmitted = ({
  text,
  task,
  exampleTexts,
}: SubmittedPrompt): void => {
  if (!text.trim()) {
    return;
  }
  track("landing_prompt_submitted", {
    task,
    isEdited: !exampleTexts.includes(text),
  });
};
