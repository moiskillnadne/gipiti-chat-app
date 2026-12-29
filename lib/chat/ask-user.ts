/**
 * The clarifying questions of the `askUser` tool: its input schema and what the
 * server and the client both derive from a stored message.
 */
import { z } from "zod";
import { isInterruptedMessage } from "@/lib/messages/interrupted";
import type { ChatMessage } from "@/lib/types";

export const ASK_USER_TOOL_NAME = "askUser";

const optionSchema = z.object({
  label: z
    .string()
    .min(1)
    .max(200)
    .describe("Short answer option, distinct from the others, plain text"),
  description: z
    .string()
    .max(400)
    .optional()
    .describe("One line on what choosing it means, plain text"),
});

const questionSchema = z.object({
  question: z
    .string()
    .min(1)
    .max(500)
    .describe("The question, plain text without Markdown, in user's language"),
  options: z
    .array(optionSchema)
    .max(6)
    .describe(
      "Likely answers; empty when they cannot be listed (a name, a number, a link): the user types it. No 'other' option: the card adds one"
    ),
  isMultiple: z
    .boolean()
    .optional()
    .describe("True if several options may be chosen"),
});

export const askUserInputSchema = z.object({
  title: z
    .string()
    .min(1)
    .max(120)
    .optional()
    .describe("Short card heading, plain text, in the user's language"),
  questions: z
    .array(questionSchema)
    .min(1)
    .max(4)
    .describe("The questions, the fewest that change the result"),
});

export type AskUserInput = z.infer<typeof askUserInputSchema>;

export type AskUserQuestion = AskUserInput["questions"][number];

/** The questions a message part showed, or null. A stored part is not trusted. */
export const getAskedQuestions = (
  part: ChatMessage["parts"][number]
): AskUserInput | null => {
  if (part.type !== "tool-askUser" || part.state !== "output-available") {
    return null;
  }
  const parsed = askUserInputSchema.safeParse(part.input);

  return parsed.success ? parsed.data : null;
};

export type PendingQuestions = {
  messageId: string;
  input: AskUserInput;
};

/** How many questions one card may hold, over all the calls of a message. */
const MAX_CARD_QUESTIONS = 8;

/**
 * The questions still waiting for an answer: only those of the last message,
 * since any later message answers or drops them. A stopped turn asks nothing.
 * A model may call the tool several times: one card holds all their questions.
 */
export const findPendingQuestions = (
  messages: readonly ChatMessage[]
): PendingQuestions | null => {
  const last = messages.at(-1);
  if (last?.role !== "assistant" || isInterruptedMessage(last)) {
    return null;
  }
  const asked = last.parts
    .map(getAskedQuestions)
    .filter((input) => input !== null);
  if (asked.length === 0) {
    return null;
  }
  const title = asked.find((input) => input.title)?.title;
  const questions = asked
    .flatMap((input) => input.questions)
    .slice(0, MAX_CARD_QUESTIONS);

  return {
    messageId: last.id,
    input: { ...(title ? { title } : {}), questions },
  };
};

export type QuestionAnswer = {
  /** Labels of the chosen options. */
  selected: readonly string[];
  /** The user's own text; may be empty. */
  own: string;
};

const SCHEME_PATTERN = /https?:\/\//gi;

/** A removed scheme may join its neighbours into a new one. */
const withoutSchemes = (text: string): string => {
  const stripped = text.replace(SCHEME_PATTERN, "");

  return stripped === text ? text : withoutSchemes(stripped);
};

const toOneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

/*
 * The model wrote the question and the labels, and they land in a user message,
 * whose links the server trusts (`outbound-url-policy.ts`): they must carry
 * none. The scheme goes after all other cleaning, which could assemble one.
 */

/** No `*`, so the bold around the question cannot break. */
const toQuestionLine = (question: string): string =>
  withoutSchemes(toOneLine(question.replaceAll("*", "")));

const toLabelLine = (label: string): string => withoutSchemes(toOneLine(label));

/** A line of `-` or `=` would turn the line above it into a heading. */
const RULE_LINE_PATTERN = /^([ \t]*)(?=[-=][-= \t]*$)/gm;

/**
 * The text of the user message that answers a card: Markdown, one block per
 * question. A null or empty answer reads as `skippedLabel`.
 */
export const buildAnswersText = (
  questions: readonly AskUserQuestion[],
  answers: readonly (QuestionAnswer | null)[],
  skippedLabel: string
): string =>
  questions
    .map(({ question }, index) => {
      const answer = answers[index];
      const chosen = [
        ...(answer?.selected ?? []).map(toLabelLine),
        answer?.own.trim() ?? "",
      ]
        .filter(Boolean)
        .join("; ")
        .replace(RULE_LINE_PATTERN, "$1\\");

      // Two trailing spaces: a Markdown hard break under the question.
      return `**${toQuestionLine(question)}**  \n${chosen || skippedLabel}`;
    })
    .join("\n\n");
