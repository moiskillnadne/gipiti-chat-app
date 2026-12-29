import type { AskUserInput } from "@/lib/chat/ask-user";

import type { AnswersState } from "./answers-state";

/**
 * What keeps the card away: a menu for a moment, or work of the user (a
 * dictation, an upload) that must stay on screen.
 */
export type ComposerBlock = "none" | "menu" | "work";

/** The waiting questions, as the composer gets them. */
export type ComposerQuestions = {
  messageId: string;
  input: AskUserInput;
  /** The card is wanted in the composer's place. */
  isOpen: boolean;
  /** What the user had answered when the card was last closed. */
  savedAnswers: AnswersState | undefined;
  onAnswersChange: (answers: AnswersState) => void;
  onSubmitted: () => void;
  onDismiss: () => void;
  onBlockChange: (block: ComposerBlock) => void;
};
