/**
 * Output tokens added to the estimate, per completion, when a request asks for
 * reasoning by effort only and the model's provider counts thinking tokens on
 * top of the output cap. Measured on the real gateway: an `anthropic` model
 * with `max_tokens: 300` produced 927 completion tokens, 590 of them
 * reasoning; a `google` model kept them inside the cap (292 of 300); OpenAI
 * counts them inside by its API. How the gateway maps an effort to a budget
 * for each provider is not documented, so this is a guess sized to cover the
 * large budgets, not a known number.
 */
export const EFFORT_ONLY_REASONING_TOKENS = 32_000;

/** Gateway provider prefixes whose reasoning tokens stay inside the cap. */
export const PROVIDERS_COUNTING_REASONING_INSIDE_CAP: readonly string[] = [
  "openai",
  "google",
];

/** Efforts that ask for little or no reasoning. */
const LOW_EFFORTS = new Set(["none", "minimal"]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isReasoningEffort = (value: unknown): boolean =>
  typeof value === "string" && value !== "" && !LOW_EFFORTS.has(value);

/**
 * Whether the body asks for reasoning without a token budget: a `reasoning`
 * object that does not switch it off (`effort` `none` / `minimal`, `enabled:
 * false`), a `reasoning_effort` above minimal, or a `thinking` object of type
 * `enabled` / `adaptive` with no budget, or `include_reasoning: true`
 * (OpenRouter's spelling of `reasoning: {}`).
 */
export const asksForReasoningByEffort = (
  body: Record<string, unknown>
): boolean => {
  const { reasoning, thinking } = body;
  if (body.include_reasoning === true) {
    return true;
  }
  if (isReasoningEffort(body.reasoning_effort)) {
    return true;
  }
  if (isRecord(reasoning)) {
    const isSwitchedOff =
      (typeof reasoning.effort === "string" &&
        LOW_EFFORTS.has(reasoning.effort)) ||
      reasoning.enabled === false;
    if (!isSwitchedOff) {
      return true;
    }
  }

  return (
    isRecord(thinking) &&
    (thinking.type === "enabled" || thinking.type === "adaptive") &&
    thinking.budget_tokens == null &&
    thinking.budgetTokens == null
  );
};

/** Whether the model's reasoning tokens are counted inside its output cap. */
export const countsReasoningInsideCap = (gatewayModelId: string): boolean =>
  PROVIDERS_COUNTING_REASONING_INSIDE_CAP.some((provider) =>
    gatewayModelId.startsWith(`${provider}/`)
  );

/**
 * The extra output tokens per completion for a body that asks for reasoning by
 * effort only, 0 when it does not, or the model counts it inside the cap.
 */
export const effortOnlyReasoningTokens = (
  body: Record<string, unknown>,
  gatewayModelId: string
): number =>
  asksForReasoningByEffort(body) && !countsReasoningInsideCap(gatewayModelId)
    ? EFFORT_ONLY_REASONING_TOKENS
    : 0;
