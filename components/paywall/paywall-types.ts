import type { PaywallTrigger } from "./paywall-rules";

/** The state a tester asks to see with `?paywall=`. */
export type PaywallPreview = "50" | "75" | "empty";

/** One opening of the window. */
export type PaywallOpening = {
  trigger: PaywallTrigger;
  /** Which opening in this browser this is; 0 in the preview. */
  showNumber: number;
  preview: PaywallPreview | null;
  /** The chat where a question waits for an answer. */
  questionChatId: string | null;
};
