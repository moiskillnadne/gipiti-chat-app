import { z } from "zod";
import { ONBOARDING_QUIZ_BONUS_MAJOR_UNITS } from "@/lib/billing/constants";
import { ONBOARDING_QUIZ_KEY, type QuizAnswers } from "@/lib/quiz/types";
import { boundedList } from "@/lib/validation/bounded-list";

// Server-side definition of each reward quiz: how much it grants and how its
// answers are validated. Adding a future quiz = one more entry here plus its
// structure/i18n on the client.
export type QuizDefinition = {
  bonusMajorUnits: number;
  schema: z.ZodType<QuizAnswers>;
};

// Several choices: at least one, and no more than there are options.
const choices = <Value extends string>(options: [Value, ...Value[]]) =>
  boundedList(z.enum(options), { minLength: 1, maxLength: options.length });

const onboardingAnswersSchema = z
  .object({
    sphere: z.enum(["it", "marketing", "student", "other"]),
    sphere_other: z.string().trim().min(1).max(500).optional(),
    purpose: choices(["work", "study", "personal", "explore"]),
    create: choices(["text", "image", "code", "video"]),
    models: choices(["gpt", "claude", "gemini", "grok", "none"]),
    level: z.number().int().min(1).max(5),
    contacts: z.string().trim().min(1).max(500),
  })
  .refine(
    (data) =>
      data.sphere !== "other" || (data.sphere_other?.trim().length ?? 0) > 0,
    { message: "sphere_other is required", path: ["sphere_other"] }
  );

const QUIZ_REGISTRY: Record<string, QuizDefinition> = {
  [ONBOARDING_QUIZ_KEY]: {
    bonusMajorUnits: ONBOARDING_QUIZ_BONUS_MAJOR_UNITS,
    schema: onboardingAnswersSchema,
  },
};

export function getQuizDefinition(key: string): QuizDefinition | undefined {
  // Own keys only: `constructor` or `toString` must not find a definition.
  return Object.hasOwn(QUIZ_REGISTRY, key) ? QUIZ_REGISTRY[key] : undefined;
}
