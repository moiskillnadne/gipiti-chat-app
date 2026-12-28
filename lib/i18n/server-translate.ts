import { createTranslator, type TranslateFn } from "./format";
import { serverMessages } from "./server-dictionary";

export type { TranslateFn } from "./format";

/**
 * `useTranslations` / `getTranslations` with the server-only texts, for server
 * components. `lib/i18n/__tests__/shipped-messages.test.ts` fails when a text
 * is asked for where it is not available.
 */
export function useTranslations(namespace?: string): TranslateFn {
  return createTranslator(serverMessages, namespace);
}

// biome-ignore lint/suspicious/useAwait: matches next-intl's async signature for server-side usage
export async function getTranslations(
  namespace?: string
): Promise<TranslateFn> {
  return createTranslator(serverMessages, namespace);
}
