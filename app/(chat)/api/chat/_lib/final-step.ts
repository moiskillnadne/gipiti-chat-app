import type { ModelMessage } from "ai";

/**
 * Sent as the last user turn of the final step. It is English like the system
 * prompt, so it asks for the answer in the user's language: otherwise the model
 * may answer the reminder in English.
 */
export const FINAL_ANSWER_REMINDER =
  "Please write your final answer now, based on the information you've gathered, in the language of the user's request. Do not call any more tools.";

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
 * Tools are forbidden in one of two ways. With `shouldKeepTools` (Anthropic)
 * the definitions stay in the request: they open the cached prompt prefix, so
 * removing them makes the whole prompt a cache write again and drops the
 * thinking blocks of earlier steps (`prefix_binding_mismatch`). Other providers
 * get no tools at all: `toolChoice: "none"` has not been probed for them.
 */
export const prepareFinalStep = ({
  stepNumber,
  stepLimit,
  messages,
  shouldKeepTools,
}: FinalStepInput): FinalStepSettings => {
  if (stepNumber < stepLimit - 1) {
    return {};
  }

  const reminded: ModelMessage[] = [
    ...messages,
    { role: "user", content: FINAL_ANSWER_REMINDER },
  ];

  return shouldKeepTools
    ? { toolChoice: "none", messages: reminded }
    : { activeTools: [], messages: reminded };
};
