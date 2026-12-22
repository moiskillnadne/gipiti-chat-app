/**
 * Old model id → the current model of its line. The picker moves an old model
 * to "Старые версии" and shows which model replaced it.
 *
 * When a model gets a newer version, add `old → new` here and repoint every
 * entry that pointed at the old one (an old model's successor must be current,
 * never another old model).
 */
export const MODEL_SUCCESSORS: Readonly<Record<string, string>> = {
  // Claude
  // sonnet-5.5 stays current next to sonnet-5.6 until the default model is switched.
  "sonnet-5": "sonnet-5.5",
  "sonnet-4.6": "sonnet-5.5",
  "opus-5": "opus-5.6",
  "opus-4.8": "opus-5.6",
  "opus-5.5": "opus-5.6",
  "haiku-4.5": "haiku-5.5",
  "fable-5.1": "fable-5.2",

  // GPT
  "gpt-6.1-sol": "gpt-6.2-sol",
  "gpt-6-sol": "gpt-6.2-sol",
  "gpt-5.6-sol": "gpt-6.2-sol",
  "gpt-5.5": "gpt-6.2-sol",
  "gpt-5.6-luna": "gpt-6-luna",
  "gpt-5.4-mini": "gpt-6-luna",
  "gpt-5.4-nano": "gpt-6-luna",
  "gpt-6-astra": "gpt-6.3-astra",
  "gpt-6.2-astra": "gpt-6.3-astra",
  "gpt-5.6-terra": "gpt-6.1-terra",

  // Gemini
  "gemini-3.1-pro": "gemini-helium",
  "gemini-4-hydrogen": "gemini-helium",
  "gemini-3.7-flash": "gemini-3.8-flash",
  "gemini-3.6-flash": "gemini-3.8-flash",
  "gemini-3.5-flash": "gemini-3.8-flash",

  // DeepSeek
  "deepseek-v4-flash": "deepseek-v4.1-flash-1214",
  "deepseek-v4.1-flash": "deepseek-v4.1-flash-1214",
  "deepseek-v4.1-flash-1017": "deepseek-v4.1-flash-1214",

  // Meta
  "muse-ember": "muse-ember-1.1",

  // Grok
  "grok-4.6": "grok-4.7",
  "grok-4.5": "grok-4.7",
  "grok-4.3": "grok-4.7",

  // GLM
  "glm-5.3": "glm-5.4",

  // Qwen
  "qwen3.8-max": "qwen4-max",
  "qwen3.8-max-prime": "qwen4-max",
  "qwen3.7-flash": "qwen3.8-flash",

  // Images
  "nano-banana-2.1": "nano-banana-3",
  "gemini-3.1-flash-image": "nano-banana-3",
  "grok-imagine-image": "grok-imagine-image-2.0",
  "gpt-image-2.5-flare": "gpt-image-2.6-flare",
  "gpt-image-2.5-sunburst": "gpt-image-2.6-sunburst",
  "gpt-image-2": "gpt-image-2.6-sunburst",
  "flux-3-image": "flux-3.1-image",
  "flux-2-max": "flux-3.1-image",
  "recraft-v4.1-flash": "recraft-v4.1-flash-v2",
  "seedream-5.0-pro": "seedream-5.5",
  "seedream-4.5": "seedream-5.5",
  "mai-image-2.6": "mai-image-2.7",
  "mai-image-2.6-flash": "mai-image-2.7-flash",

  // Video
  "flux-3-video": "flux-3.1-video",
  // kling-v3.0 stays current while kling-4.5 is a preview.
  "kling-v2.6-t2v": "kling-v3.0-t2v",
  "kling-v2.5-turbo-t2v": "kling-v3.0-t2v",
  "seedance-2.5": "seedance-2.6",
  "seedance-2.0": "seedance-2.6",
  "seedance-2.5-flash": "seedance-2.6-flash",
  "seedance-2.0-fast": "seedance-2.6-flash",
};

export function getSuccessorId(modelId: string): string | undefined {
  return Object.hasOwn(MODEL_SUCCESSORS, modelId)
    ? MODEL_SUCCESSORS[modelId]
    : undefined;
}

export function isOldModelVersion(modelId: string): boolean {
  return getSuccessorId(modelId) !== undefined;
}
