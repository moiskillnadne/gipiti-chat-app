import type { ModelMessage } from "ai";

import { getModelById } from "@/lib/ai/models";

/**
 * Sent as the last user turn of the final step. It is English like the system
 * prompt, so it asks for the answer in the user's language: otherwise the model
 * may answer the reminder in English.
 */
export const FINAL_ANSWER_REMINDER =
  "Please write your final answer now, based on the information you've gathered, in the language of the user's request. Do not call any more tools.";

/** Providers probed to keep their prompt cache under `toolChoice: "none"`. */
const TOOL_KEEPING_PROVIDERS: readonly string[] = ["anthropic", "openai"];

/** Whether the model's last step keeps the tools, see `prepareFinalStep`. */
export const keepsToolsOnFinalStep = (modelId: string): boolean => {
  const provider = getModelById(modelId)?.provider;
  return provider !== undefined && TOOL_KEEPING_PROVIDERS.includes(provider);
};

/** Added to the reminder when the balance, not the step limit, ends the turn. */
export const LOW_BALANCE_FINAL_NOTE =
  "The user's balance does not cover more steps, so this is the last step. Say in one short sentence, in the language of the user's request, that the answer was shortened for that reason.";

type FinalStepInput = {
  /** Zero-based number of the step `prepareStep` is preparing. */
  stepNumber: number;
  /** The `isStepCount` limit of the turn. */
  stepLimit: number;
  /** The prompt the SDK built for this step; never mutated. */
  messages: ModelMessage[];
  /**
   * Keep the tool definitions in the request and forbid calls with
   * `toolChoice: "none"` instead of removing the tools.
   */
  shouldKeepTools: boolean;
  /** Appended to the reminder. */
  note?: string;
};

type FinalStepSettings = {
  activeTools?: [];
  toolChoice?: "none";
  messages?: ModelMessage[];
};

/**
 * Settings for `streamText`'s `prepareStep`: the last step the turn may take
 * may not call tools and gets a reminder to answer, so a turn that spent its
 * steps on tool calls still ends with text.
 *
 * The turn reaches the last step only when the step before it called tools, so
 * the last step always gets this treatment: tool calls made there would run,
 * but the model would never read their results and the turn would end with no
 * answer.
 *
 * The reminder is a user message. As an assistant message it made the prompt end
 * with a model turn, which Gemini refuses ("Requests ending with a model turn
 * are not supported") and newer Anthropic models refuse as a prefill. A system
 * message is not an option: Gemini allows those only at the start.
 *
 * Tools are forbidden in one of two ways. With `shouldKeepTools` (Anthropic and
 * OpenAI) the definitions stay in the request with `toolChoice: "none"`: they
 * open the cached prompt prefix, so removing them loses the whole prompt cache
 * (and on Anthropic drops the thinking blocks of earlier steps,
 * `prefix_binding_mismatch`). Everyone else gets no tools at all. Gemini loses
 * the cache under `none` too and may call a tool anyway, which the SDK fails
 * with `ToolChoiceViolationError`; other providers were not probed.
 */
export const prepareFinalStep = ({
  stepNumber,
  stepLimit,
  messages,
  shouldKeepTools,
  note,
}: FinalStepInput): FinalStepSettings => {
  if (stepNumber < stepLimit - 1) {
    return {};
  }

  const reminded: ModelMessage[] = [
    ...messages,
    {
      role: "user",
      content: note
        ? `${FINAL_ANSWER_REMINDER} ${note}`
        : FINAL_ANSWER_REMINDER,
    },
  ];

  return shouldKeepTools
    ? { toolChoice: "none", messages: reminded }
    : { activeTools: [], messages: reminded };
};
