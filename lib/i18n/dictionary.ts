import errors from "../../messages/ru.errors.json" with { type: "json" };
import ru from "../../messages/ru.json" with { type: "json" };

/**
 * The dictionary that ships to the browser. The `errors` namespace lives in its
 * own file (`messages/ru.errors.json`) so the root error boundaries can load
 * just those strings through `lib/i18n/errors.ts`; both are merged here, so
 * `useTranslations("errors")` keeps working everywhere. Long texts that only
 * the server renders are in `messages/ru.server.json` (`server-dictionary.ts`).
 */
export const messages = { ...ru, errors } as Record<string, unknown>;

export type Messages = typeof ru & { errors: typeof errors };
