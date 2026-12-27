import { createHash } from "node:crypto";
import { z } from "zod/v4";
import { INVISIBLE_PATTERN } from "@/server/modules/integrations/tool-definitions";

/**
 * The question a service asks before it makes a change (MCP form elicitation,
 * which Google uses for mail to others, trashing and the like). The user sees
 * it on the card and picks one of its choices; nothing here answers for them.
 * One choice field is all that is understood: anything else is not guessed at.
 */

/** The one field of Google's form. */
export const CHOICE_FIELD = "approval_choice";

const MAX_MESSAGE_CHARS = 4000;
const MAX_TITLE_CHARS = 300;
const MAX_CHOICES = 10;
const MAX_VALUE_CHARS = 64;
const MAX_LABEL_CHARS = 200;
const PROMPT_ID_CHARS = 32;
const DENIAL_PATTERN = /deny|decline|reject/i;

export type ServiceChoice = { value: string; label: string };

export type ServiceQuestion = {
  kind: "choice";
  message: string;
  title: string | null;
  choices: ServiceChoice[];
};

export type ServicePrompt = ServiceQuestion | { kind: "unsupported" };

const schema = z.object({
  message: z.string(),
  requestedSchema: z.object({
    type: z.literal("object"),
    properties: z.strictObject({
      [CHOICE_FIELD]: z.object({
        type: z.literal("string").optional(),
        title: z.string().optional(),
        enum: z.array(z.string().min(1).max(MAX_VALUE_CHARS)),
        enumNames: z.array(z.string()).optional(),
      }),
    }),
    required: z.array(z.literal(CHOICE_FIELD)).optional(),
  }),
});

const clean = (text: string): string =>
  text.replace(INVISIBLE_PATTERN, "").trim();

/** Text over a bound is not cut: the user must see all of what they approve. */
export const readServicePrompt = (params: unknown): ServicePrompt => {
  const unsupported = { kind: "unsupported" } as const;
  const parsed = schema.safeParse(params);
  if (!parsed.success) {
    return unsupported;
  }
  const { requestedSchema } = parsed.data;
  const field = requestedSchema.properties[CHOICE_FIELD];
  const values = field.enum;
  const message = clean(parsed.data.message);
  const title = clean(field.title ?? "");
  const choices = values.map((value, index) => ({
    value,
    label: clean(field.enumNames?.[index] ?? value),
  }));
  const isShowable =
    message !== "" &&
    message.length <= MAX_MESSAGE_CHARS &&
    title.length <= MAX_TITLE_CHARS &&
    choices.length > 0 &&
    choices.length <= MAX_CHOICES &&
    new Set(values).size === values.length &&
    choices.every(
      ({ value, label }) =>
        // The value goes back as it came, so it must be what it looks like.
        clean(value) === value &&
        label !== "" &&
        label.length <= MAX_LABEL_CHARS
    );

  return isShowable
    ? { kind: "choice", message, title: title || null, choices }
    : unsupported;
};

/** The same question with the same choices has the same id. */
export const promptIdOf = ({
  message,
  title,
  choices,
}: ServiceQuestion): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        message,
        title,
        choices.map(({ value, label }) => [value, label]),
      ])
    )
    .digest("hex")
    .slice(0, PROMPT_ID_CHARS);

export const isDenialChoice = (value: string): boolean =>
  DENIAL_PATTERN.test(value);
