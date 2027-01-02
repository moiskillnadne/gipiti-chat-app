import type { PaywallTrigger } from "./paywall-rules";

/** The state a tester asks to see with `?paywall=`. */
export type PaywallPreview = "50" | "75" | "empty";

export type PaywallQuestion = { chatId: string; questionId: string };

/** One opening of the window. */
export type PaywallOpening = {
  trigger: PaywallTrigger;
  /**
   * Which opening in this browser this is. 0 for one that sends no events: the
   * preview, and a held or recovered payment.
   */
  showNumber: number;
  preview: PaywallPreview | null;
  /** The question that waits for an answer, and its chat. */
  question: PaywallQuestion | null;
};
