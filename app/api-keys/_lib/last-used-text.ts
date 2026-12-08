import type { TranslateFn } from "@/lib/i18n/translate";
import type { LastUsed } from "./format-key-dates";

/**
 * The words for `describeLastUsed`, from the `apiKeys.lastUsed` namespace.
 * `neverText` is what to show for a key that was never used.
 */
export const formatLastUsed = (
  lastUsed: LastUsed,
  t: TranslateFn,
  neverText: string
): string => {
  switch (lastUsed.kind) {
    case "never":
      return neverText;
    case "justNow":
      return t("justNow");
    case "minutesAgo":
      return t("minutesAgo", { count: lastUsed.count });
    case "hoursAgo":
      return t("hoursAgo", { count: lastUsed.count });
    case "yesterday":
      return t("yesterday", { time: lastUsed.time });
    case "date":
      return t("date", { date: lastUsed.date });
    default:
      return neverText;
  }
};
