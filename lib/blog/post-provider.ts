/** The model makers an article's title may name, for its picture in a list. */
const PROVIDER_NAMES = [
  [/\bOpenAI\b/, "openai"],
  [/\bClaude\b/, "anthropic"],
  [/\bGemini\b/, "google"],
  [/\bDeepSeek\b/, "deepseek"],
] as const;

export type PostProvider = (typeof PROVIDER_NAMES)[number][1];

/** The maker the title names, or null: such an article gets a code sign. */
export const findPostProvider = (title: string): PostProvider | null =>
  PROVIDER_NAMES.find(([pattern]) => pattern.test(title))?.[1] ?? null;
