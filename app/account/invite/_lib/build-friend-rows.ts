import { toMoscowDay } from "@/app/account/spending/_lib/month";
import type { ReferralFriendDto } from "@/client/shared/api/types";
import { formatCurrency } from "@/lib/billing/money";
import type { TranslateFn } from "@/lib/i18n/translate";
import { formatRuDate, formatRuDayMonth } from "@/lib/utils/format-billing";

export type FriendRow = {
  key: string;
  title: string;
  /** Null for a status this build does not know. */
  detail: string | null;
  amountText: string | null;
  /** The bonus is on the balance, not only expected. */
  isCredit: boolean;
};

const KNOWN_STATUSES: ReadonlySet<string> = new Set([
  "registered",
  "awaiting_payout",
  "paid",
  "refunded",
  "limit",
  "not_counted",
]);

/**
 * The wire gives Moscow days (`YYYY-MM-DD`); one is read as midnight UTC, which
 * is the same day in Moscow. A day of another year says which.
 */
const formatJoinDay = (day: string, currentYear: string): string =>
  day.startsWith(currentYear)
    ? formatRuDayMonth(new Date(day))
    : formatRuDate(new Date(day));

const describeStatus = (
  { status, payoutAt }: ReferralFriendDto,
  t: TranslateFn
): string | null => {
  if (!KNOWN_STATUSES.has(status)) {
    return null;
  }
  if (status !== "awaiting_payout") {
    return t(`friend.${status}`);
  }

  return payoutAt
    ? t("friend.awaiting_payout", {
        date: formatRuDayMonth(new Date(payoutAt)),
      })
    : t("friend.awaiting_payout_undated");
};

const toRow = (
  friend: ReferralFriendDto,
  key: string,
  { t, currentYear }: { t: TranslateFn; currentYear: string }
): FriendRow => {
  const { joinedAt, status, bonus } = friend;
  const isCredit = status === "paid";
  const amount = bonus
    ? formatCurrency(bonus.amountMinor, bonus.currencyCode)
    : null;

  return {
    key,
    title: t("friend.name", { date: formatJoinDay(joinedAt, currentYear) }),
    detail: describeStatus(friend, t),
    amountText: amount && isCredit ? `+${amount}` : amount,
    isCredit,
  };
};

/**
 * The list's rows. A friend has no id on purpose, so the key is the sign-up
 * moment plus how many friends before it share that moment.
 */
export const buildFriendRows = (
  friends: ReferralFriendDto[],
  {
    t,
    now,
  }: {
    /** Scoped to `account.invite`. */
    t: TranslateFn;
    now: Date;
  }
): FriendRow[] => {
  // New Year in Moscow comes three hours before it does in UTC.
  const currentYear = toMoscowDay(now).slice(0, "YYYY".length);
  const seen = new Map<string, number>();

  return friends.map((friend) => {
    const occurrence = seen.get(friend.joinedAt) ?? 0;
    seen.set(friend.joinedAt, occurrence + 1);

    return toRow(friend, `${friend.joinedAt}#${occurrence}`, {
      t,
      currentYear,
    });
  });
};
