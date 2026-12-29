import type { ModelProvider } from "@/lib/ai/models";
import type { CatalogModel } from "@/lib/marketing/models-catalog";

/** How people write a vendor's models, beside the names in the catalog. */
const PROVIDER_ALIASES: Partial<Record<ModelProvider, readonly string[]>> = {
  openai: ["OpenAI", "ChatGPT", "чат гпт", "гпт", "джипити", "опенаи"],
  anthropic: ["клод", "антропик"],
  google: ["гемини", "джемини", "гугл"],
  xai: ["грок"],
  klingai: ["клинг"],
  deepseek: ["дипсик"],
  bytedance: ["сиданс", "сидрим"],
  alibaba: ["квен"],
  perplexity: ["перплексити"],
  moonshotai: ["кими"],
  mistral: ["мистраль"],
  meta: ["мета"],
  bfl: ["флюкс"],
  recraft: ["рекрафт"],
  minimax: ["минимакс"],
  zai: ["глм"],
  xiaomi: ["сяоми"],
  microsoft: ["майкрософт"],
};

/** Aliases of single models, by a part of the name. */
const NAME_ALIASES: readonly [part: string, alias: string][] = [
  ["Nano Banana", "нано банана"],
  ["Veo", "вео"],
];

/** Keeps a word of the query from matching across two names. */
const SEPARATOR = "|";
const WHITESPACE = /\s+/;
const IGNORED = /[\s-]+/g;

const fold = (value: string): string =>
  value.toLowerCase().replaceAll("ё", "е");

const compact = (value: string): string => fold(value).replace(IGNORED, "");

/** What the search reads of a model. */
export const toSearchText = (
  model: Pick<CatalogModel, "name" | "vendor" | "provider">
): string =>
  [
    model.name,
    model.vendor,
    ...(PROVIDER_ALIASES[model.provider] ?? []),
    ...NAME_ALIASES.filter(([part]) => model.name.includes(part)).map(
      ([, alias]) => alias
    ),
  ].join(SEPARATOR);

/**
 * Every word of the query has to occur in one of the model's names. Case, `ё`,
 * spaces and hyphens make no difference.
 */
export const isModelMatch = (haystack: string, query: string): boolean => {
  const text = haystack.split(SEPARATOR).map(compact).join(SEPARATOR);

  return (
    text.includes(compact(query)) ||
    fold(query)
      .trim()
      .split(WHITESPACE)
      .every((word) => text.includes(compact(word)))
  );
};
