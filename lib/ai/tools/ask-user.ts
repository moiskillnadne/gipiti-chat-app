import { tool } from "ai";
import { askUserInputSchema } from "@/lib/chat/ask-user";

/**
 * Static: the answers are not a tool result, they arrive as the next user
 * message. «Пропущено» is what the card writes for a skipped question.
 */
const SHOWN_RESULT = {
  status: "shown",
  note:
    "The questions are on the user's screen. The next user message holds the " +
    "answers, or whatever the user wrote instead. «Пропущено» means the user " +
    "leaves that choice to you: pick a sensible default, say which one, and " +
    "go on. Do not ask the same thing again.",
} as const;

export const askUser = tool({
  // Sent with every request: keep it short.
  description: `Show the user a card with 1-4 questions; your turn ends there.

Use it when the request can be understood in clearly different ways, a wrong guess would waste the user's time (a long text, a document, a presentation, a plan, code, a paid image) and the likely answers are few or short; also when the user asks to be asked questions first.

Do not use it for: simple or factual questions, chat, translation, small edits; when a sensible default exists (use it and say so); to ask permission or to confirm; for what the user already said or the chat, project or memory context answers; right after the user has answered a card, unless something new is needed.

Ask only what changes the result, with the fewest questions. When you need a clarification, use this tool instead of writing the questions as text. A question whose answer cannot be listed gets an empty "options" list and a text field, never made-up options such as "I will write it". Write one short sentence before the call and nothing after it; do not repeat the questions in text. Call it once with all the questions, alone, not together with other tools.`,
  inputSchema: askUserInputSchema,
  execute: () => SHOWN_RESULT,
});
