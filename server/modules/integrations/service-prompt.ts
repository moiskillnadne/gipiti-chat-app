import { createHash } from "node:crypto";
import { z } from "zod/v4";
import { INVISIBLE_PATTERN } from "@/server/modules/integrations/tool-definitions";

/**
 * The question a service asks before it makes a change (MCP form elicitation,
 * which Google uses for mail to others, trashing and the like). The user sees
 * it on the card and picks one of its approvals; nothing here answers for them.
 * One choice field is all that is understood, and only choices whose meaning is
 * clear: anything else is not guessed at.
 */

/** The one field of Google's form. */
export const CHOICE_FIELD = "approval_choice";

const MAX_MESSAGE_CHARS = 4000;
const MAX_TITLE_CHARS = 300;
const MAX_DESCRIPTION_CHARS = 1000;
const MAX_CHOICES = 10;
const MAX_VALUE_CHARS = 64;
const MAX_LABEL_CHARS = 200;
const PROMPT_ID_CHARS = 32;
const APPROVAL_PATTERN = /^(?:allow|approve|accept)(?![a-z])/i;
const REFUSAL_PATTERN =
  /^(?:deny|decline|reject|disallow|block|cancel|no|never)(?![a-z])/i;
const LASTING_PATTERN = /always|forever|permanent|remember/i;

export type ServiceChoice = { value: string; label: string };

export type ServiceQuestion = {
  kind: "choice";
  message: string;
  title: string | null;
  description: string | null;
  /** The approvals only: the card has its own refusal. */
  choices: ServiceChoice[];
};

export type ServicePrompt = ServiceQuestion | { kind: "unsupported" };

const value = z.string().min(1).max(MAX_VALUE_CHARS);
const fieldTexts = {
  type: z.literal("string").optional(),
  title: z.string().optional(),
  description: z.string().optional(),
};
const options = z.array(
  z.object({ const: value, title: z.string().optional() })
);

/** The two ways a JSON schema of a form names its choices. */
const fieldSchema = z.union([
  z.object({
    ...fieldTexts,
    enum: z.array(value),
    enumNames: z.array(z.string()).optional(),
  }),
  z.object({ ...fieldTexts, oneOf: options }),
  z.object({ ...fieldTexts, anyOf: options }),
]);

type ChoiceField = z.infer<typeof fieldSchema>;

const schema = z.object({
  message: z.string(),
  requestedSchema: z.object({
    type: z.literal("object"),
    properties: z.strictObject({ [CHOICE_FIELD]: fieldSchema }),
    required: z.array(z.literal(CHOICE_FIELD)).optional(),
  }),
});

const clean = (text: string): string =>
  text.replace(INVISIBLE_PATTERN, "").trim();

const choicesOf = (field: ChoiceField): ServiceChoice[] => {
  if ("enum" in field) {
    return field.enum.map((entry, index) => ({
      value: entry,
      label: clean(field.enumNames?.[index] ?? entry),
    }));
  }

  return ("oneOf" in field ? field.oneOf : field.anyOf).map((option) => ({
    value: option.const,
    label: clean(option.title ?? option.const),
  }));
};

/** Text over a bound is not cut: the user must see all of what they approve. */
export const readServicePrompt = (params: unknown): ServicePrompt => {
  const unsupported = { kind: "unsupported" } as const;
  const parsed = schema.safeParse(params);
  if (!parsed.success) {
    return unsupported;
  }
  const field = parsed.data.requestedSchema.properties[CHOICE_FIELD];
  const choices = choicesOf(field);
  const message = clean(parsed.data.message);
  const title = clean(field.title ?? "");
  const description = clean(field.description ?? "");
  const isShowable =
    message !== "" &&
    message.length <= MAX_MESSAGE_CHARS &&
    title.length <= MAX_TITLE_CHARS &&
    description.length <= MAX_DESCRIPTION_CHARS &&
    choices.length <= MAX_CHOICES &&
    new Set(choices.map((choice) => choice.value)).size === choices.length &&
    choices.every(
      (choice) =>
        // The value goes back as it came, so it must be what it looks like.
        clean(choice.value) === choice.value &&
        choice.label !== "" &&
        choice.label.length <= MAX_LABEL_CHARS &&
        (APPROVAL_PATTERN.test(choice.value) ||
          REFUSAL_PATTERN.test(choice.value))
    );
  const approvals = choices.filter((choice) =>
    APPROVAL_PATTERN.test(choice.value)
  );

  return isShowable && approvals.length > 0
    ? {
        kind: "choice",
        message,
        title: title || null,
        description: description || null,
        choices: approvals,
      }
    : unsupported;
};

/** Whether the service will remember the answer and not ask again. */
export const isLastingChoice = (choice: string): boolean =>
  LASTING_PATTERN.test(choice);

/** The same question with the same choices has the same id. */
export const promptIdOf = ({
  message,
  title,
  description,
  choices,
}: ServiceQuestion): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        message,
        title,
        description,
        choices.map((choice) => [choice.value, choice.label]),
      ])
    )
    .digest("hex")
    .slice(0, PROMPT_ID_CHARS);

const isRecord = (input: unknown): input is Record<string, unknown> =>
  typeof input === "object" && input !== null && !Array.isArray(input);

const bounded = (text: unknown): string =>
  String(text).slice(0, MAX_VALUE_CHARS);

/**
 * The shape of a question that was not understood, for the log: names, types
 * and choice values, never its message or titles.
 */
export const describePromptShape = (
  params: unknown
): { name: string; type: string; values: string[] }[] => {
  const requested = isRecord(params) ? params.requestedSchema : undefined;
  const properties =
    isRecord(requested) && isRecord(requested.properties)
      ? requested.properties
      : {};

  return Object.entries(properties)
    .slice(0, MAX_CHOICES)
    .map(([name, field]) => {
      const entry = isRecord(field) ? field : {};
      const listed = [entry.enum, entry.oneOf, entry.anyOf].find(Array.isArray);

      return {
        name: bounded(name),
        type: bounded(entry.type ?? "none"),
        values: (listed ?? [])
          .slice(0, MAX_CHOICES)
          .map((item: unknown) => bounded(isRecord(item) ? item.const : item)),
      };
    });
};
