import type { MemoryFactDto } from "@/client/shared/api/types";
import type { TranslateFn } from "@/lib/i18n/translate";

import { formatFactDate } from "./fact-date";

/** Where a fact came from and when it last changed. */
export const describeFactSource = (
  { origin, sourceChat, updatedAt }: MemoryFactDto,
  now: Date,
  t: TranslateFn
): string => {
  const date = formatFactDate(updatedAt, now, t("today"));
  if (sourceChat) {
    return t("sourceChat", { title: sourceChat.title, date });
  }

  return t(origin === "chat" ? "sourceDeletedChat" : "sourceUser", { date });
};
