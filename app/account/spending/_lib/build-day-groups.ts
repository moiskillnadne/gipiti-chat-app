import type {
  SpendingDayDto,
  SpendingItemDto,
} from "@/client/shared/api/types";
import type { TranslateFn } from "@/lib/i18n/translate";
import { formatExactMoney } from "../../_lib/format-exact-money";
import { formatDayLabel } from "./day-label";

/** «Все», «Чаты» or «API». */
export type SpendingFilterValue = "all" | "chat" | "api";

export type MoneyRowData = {
  key: string;
  title: string;
  details: string;
  amountText: string;
  /** A credit is drawn in the success colour. */
  isCredit?: boolean;
  href?: string;
};

export type DayGroup = { key: string; label: string; rows: MoneyRowData[] };

/** A day left with nothing is left out. */
export const filterDays = (
  days: SpendingDayDto[],
  filter: SpendingFilterValue
): SpendingDayDto[] => {
  if (filter === "all") {
    return days;
  }
  const kind = filter === "api" ? "api_key" : "chat";

  return days
    .map(({ date, items }) => ({
      date,
      items: items.filter((item) => item.kind === kind),
    }))
    .filter(({ items }) => items.length > 0);
};

const COUNT_KINDS = [
  "messages",
  "images",
  "videos",
  "searches",
  "requests",
] as const;

const buildTitle = (item: SpendingItemDto, t: TranslateFn): string => {
  if (item.kind === "api_key") {
    return item.id === null
      ? t("deletedKey")
      : t("apiKey", { name: item.title ?? "" });
  }
  if (item.kind === "chat") {
    // A chat with an empty title reads as a new one does in the sidebar.
    return item.id === null
      ? t("deletedChats")
      : item.title || t("untitledChat");
  }

  return item.title || t("types.other");
};

const buildDetails = (item: SpendingItemDto, t: TranslateFn): string => {
  const counts = COUNT_KINDS.filter((kind) => item.counts[kind] > 0).map(
    (kind) => t(`counts.${kind}`, { count: item.counts[kind] })
  );
  // The deleted chats are many chats, and a key's requests use many models.
  const hasOneModel = item.kind === "chat" && item.id !== null;

  return [hasOneModel ? item.modelName : null, ...counts]
    .filter(Boolean)
    .join(", ");
};

export const buildDayGroups = ({
  days,
  now,
  minorUnits,
  t,
}: {
  days: SpendingDayDto[];
  now: Date;
  minorUnits: number;
  /** Scoped to `account.spending`. */
  t: TranslateFn;
}): DayGroup[] =>
  days.map(({ date, items }) => ({
    key: date,
    label: formatDayLabel(date, now, {
      today: t("today"),
      yesterday: t("yesterday"),
    }),
    rows: items.map((item) => ({
      key: `${item.kind}:${item.id ?? "deleted"}`,
      title: buildTitle(item, t),
      details: buildDetails(item, t),
      amountText: formatExactMoney(
        -item.amount.amountMinor,
        item.amount.currencyCode,
        minorUnits
      ),
      href:
        item.kind === "chat" && item.id !== null
          ? `/chat/${item.id}`
          : undefined,
    })),
  }));
