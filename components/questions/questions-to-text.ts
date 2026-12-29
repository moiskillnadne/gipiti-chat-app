import { toPlainText } from "@/components/integrations/to-plain-text";
import { getAskedQuestions } from "@/lib/chat/ask-user";
import type { ChatMessage } from "@/lib/types";

/** The cards of a message as text to copy: each question over its options. */
export const questionsToText = (parts: ChatMessage["parts"]): string =>
  parts
    .flatMap((part) => getAskedQuestions(part)?.questions ?? [])
    .map(({ question, options }) =>
      [
        toPlainText(question),
        ...options.map(({ label }) => `- ${toPlainText(label)}`),
      ].join("\n")
    )
    .join("\n\n");
