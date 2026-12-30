// `import type` only: the browser imports this file, and `models.ts` is heavy.
import type { AnthropicModelId } from "./models";

/**
 * The Claude models that are asked for short titles of their thoughts.
 *
 * A hand-written list, never derived from `thinkingConfig`. Only models that
 * already think by default belong here: on Opus 4.8 and Sonnet 4.6 the setting
 * would switch thinking on and raise the price of an answer, and Haiku 4.5
 * answers 400 to it.
 */
export const CLAUDE_THOUGHT_TITLE_MODEL_IDS = [
  "fable-5.2",
  "fable-5.1",
  "opus-5.6",
  "opus-5.5",
  "opus-5",
  "sonnet-5.6",
  "sonnet-5.5",
  "sonnet-5",
  "haiku-5.5",
] as const satisfies readonly AnthropicModelId[];

const titleModelIds: ReadonlySet<string> = new Set(
  CLAUDE_THOUGHT_TITLE_MODEL_IDS
);

/** Whether the model's thoughts can come as titles, one on each line. */
export const hasClaudeThoughtTitles = (modelId: string): boolean =>
  titleModelIds.has(modelId);
