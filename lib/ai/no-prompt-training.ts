/**
 * Routes a text request only to hosts that do not train on prompts.
 *
 * Do not remove: the privacy policy (app/(legal)/legal/privacy, section 6)
 * promises this for text answers, chat titles and memory. A new call that
 * carries chat content needs it too. The gateway answers 400 for a model that
 * has no such host, and does not apply the filter to requests made with our own
 * provider key (BYOK), where our agreement with the provider applies.
 */
export const NO_PROMPT_TRAINING_OPTIONS = {
  disallowPromptTraining: true,
} as const;
